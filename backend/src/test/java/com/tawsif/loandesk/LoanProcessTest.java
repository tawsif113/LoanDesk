package com.tawsif.loandesk;

import com.tawsif.loandesk.ApplicationApi.*;
import org.flowable.engine.HistoryService;
import org.flowable.engine.RuntimeService;
import org.flowable.engine.TaskService;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;
import java.util.concurrent.*;

import static com.tawsif.loandesk.ApplicationApi.Action.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {
    "loandesk.seed=false",
    "spring.datasource.url=${TEST_DB_URL:jdbc:postgresql://localhost:5433/loandesk_test}"
})
class LoanProcessTest {
    @Autowired LoanService service;
    @Autowired RuntimeService runtime;
    @Autowired HistoryService history;
    @Autowired TaskService tasks;
    @Autowired TransactionTemplate transactions;

    private Submission request(long amount) {
        return new Submission(UUID.randomUUID(), "Sample Applicant", "Equipment", amount, 12);
    }

    private Loan start(long amount) {
        return service.submit("officer", request(amount)).loan();
    }

    private Loan decide(Loan loan, String actor, Action action) {
        return service.complete(loan.id(), actor, new Completion(loan.taskId(), action, "Checked sample.")).loan();
    }

    private void fails(int code, Runnable attempt) {
        var ex = assertThrows(ResponseStatusException.class, attempt::run);
        assertEquals(code, ex.getStatusCode().value());
    }

    private void ended(Loan loan, String outcome) {
        assertEquals(outcome, loan.stage());
        assertNull(loan.taskId());
        assertEquals(0, runtime.createProcessInstanceQuery().processInstanceId(loan.processId()).count());
        var instance = history.createHistoricProcessInstanceQuery().processInstanceId(loan.processId()).singleResult();
        assertNotNull(instance.getEndTime());
        assertEquals(outcome, instance.getEndActivityId());
        assertEquals("LD-" + loan.id(), instance.getBusinessKey());
    }

    @Test
    void atLimitOnlyCheckerRequired() {
        var review = decide(start(500000), "analyst", VERIFY);
        ended(decide(review, "checker", APPROVE), "approved");
    }

    @Test
    void oneTakaOverRequiresManagerWhoCanApproveOrDecline() {
        for (Action decision : List.of(APPROVE, DECLINE)) {
            var review = decide(start(500001), "analyst", VERIFY);
            var senior = decide(review, "checker", APPROVE);
            assertEquals("authorize", senior.stage());
            fails(403, () -> decide(senior, "checker", APPROVE));
            ended(decide(senior, "manager", decision), decision == APPROVE ? "approved" : "declined");
            fails(409, () -> decide(senior, "manager", decision));
        }
    }

    @Test
    void repeatedStageGetsFreshTaskAndOldTaskCannotBeReplayed() {
        var original = start(710000);
        var correction = decide(original, "analyst", RETURN);
        assertEquals("correct", correction.stage());
        var retry = decide(correction, "officer", RESUBMIT);
        assertEquals("verify", retry.stage());
        assertNotEquals(original.taskId(), retry.taskId());
        fails(409, () -> decide(original, "analyst", VERIFY));
        var review = decide(retry, "analyst", VERIFY);
        ended(decide(review, "checker", DECLINE), "declined");
        assertEquals(List.of("SUBMIT","RETURN","RESUBMIT","VERIFY","DECLINE"),
            service.detail(original.id()).events().stream().map(Event::action).toList());
    }

    @Test
    void invalidActionsAndWrongRolesLeaveTaskIntact() {
        fails(403, () -> service.submit("manager", request(10000)));
        var loan = start(10000);
        fails(403, () -> decide(loan, "checker", VERIFY));
        fails(422, () -> decide(loan, "analyst", APPROVE));
        assertEquals(loan, service.detail(loan.id()).loan());
        fails(404, () -> service.detail(-1));
    }

    @Test
    void retryIsIdempotentAndConflictingPayloadIsRejected() {
        var input = request(300000);
        var first = service.submit("officer", input);
        assertEquals(first, service.submit("officer", input));
        fails(409, () -> service.submit("officer", new Submission(input.requestId(),
            input.applicant(), input.purpose(), input.amount() + 1, input.months())));
        assertEquals(1, runtime.createProcessInstanceQuery().processInstanceBusinessKey("LD-" + first.loan().id()).count());
    }

    @Test
    void transactionRollbackRestoresBothTaskAndEventLog() {
        var loan = start(400000);
        transactions.executeWithoutResult(tx -> {
            assertEquals("review", decide(loan, "analyst", VERIFY).stage());
            tx.setRollbackOnly();
        });
        assertEquals(loan, service.detail(loan.id()).loan());
        assertEquals(1, service.detail(loan.id()).events().size());
        assertEquals(1, tasks.createTaskQuery().taskId(loan.taskId()).active().count());
    }

    @Test
    void webLayerRejectsInvalidAmountsAndMissingRole(@Autowired WebApplicationContext context) throws Exception {
        var web = MockMvcBuilders.webAppContextSetup(context).build();
        var body = """
            {"requestId":"%s","applicant":"Sample","purpose":"Education","amount":%s,"months":6}
            """;
        for (String amount : List.of("9999", "5000001", "10000.5")) {
            web.perform(post("/api/applications").header("X-Demo-Role", "officer")
                .contentType("application/json").content(body.formatted(UUID.randomUUID(), amount)))
                .andExpect(status().isBadRequest());
        }
        web.perform(post("/api/applications").contentType("application/json")
            .content(body.formatted(UUID.randomUUID(), "10000")))
            .andExpect(status().isBadRequest());
    }

    @Test
    void simultaneousSubmissionsShareOneProcess() throws Exception {
        var input = request(50000);
        var ready = new CyclicBarrier(2);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Detail> submit = () -> {
                ready.await(10, TimeUnit.SECONDS);
                return service.submit("officer", input);
            };
            var first = pool.submit(submit);
            var second = pool.submit(submit);
            var accepted = first.get(20, TimeUnit.SECONDS);
            assertEquals(accepted, second.get(20, TimeUnit.SECONDS));
            assertEquals(1, accepted.events().size());
        }
    }

    @Test
    void simultaneousReviewersCanOnlyDecideOnce() throws Exception {
        var review = decide(start(400000), "analyst", VERIFY);
        var ready = new CyclicBarrier(2);
        try (var pool = Executors.newVirtualThreadPerTaskExecutor()) {
            Callable<Integer> attempt = () -> {
                ready.await(10, TimeUnit.SECONDS);
                try {
                    decide(review, "checker", APPROVE);
                    return 200;
                } catch (ResponseStatusException e) {
                    return e.getStatusCode().value();
                }
            };
            var first = pool.submit(attempt);
            var second = pool.submit(attempt);
            var results = List.of(first.get(20, TimeUnit.SECONDS), second.get(20, TimeUnit.SECONDS));
            assertEquals(List.of(200, 409), results.stream().sorted().toList());
        }
        assertEquals(3, service.detail(review.id()).events().size());
    }
}
