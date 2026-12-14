package com.tawsif.loandesk;

import java.util.List;
import java.util.UUID;

import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;

import static com.tawsif.loandesk.StudioModel.*;
import static com.tawsif.loandesk.StudioModel.Kind.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = {"loandesk.seed=false","STUDIO_ADMIN_KEY=unit-test",
    "spring.datasource.url=${TEST_DB_URL:jdbc:postgresql://localhost:5433/loandesk_test}"})
class StudioTest {
    @Autowired StudioApi api;
    @Autowired StudioTrial trial;

    private String key() { return "t"+UUID.randomUUID().toString().replace("-",""); }
    private Design table(String key, int max) {
        return new Design(key, "Credit authority", DMN, "", List.of(),
            List.of(new Band(max,"checker"), new Band(5000000,"manager")));
    }
    private Design loan(String key, String table) {
        return new Design(key, "Working capital", BPMN, table, List.of(
            new Step("Check ID","analyst","Document count","number",0),
            new Step("Review","policy","","text",0),
            new Step("Final sign-off","manager","","text",800000)),List.of());
    }
    private Definition deploy(Design design,int version) { return api.publish("unit-test", new Publish(design,version)); }
    private Run start(Definition d,int amount) {
        return api.start(new Start(d.model().key(),d.version(),"Sample application",amount));
    }
    private Finish command(Run r,int i,boolean decline) {
        Work w = r.tasks().get(i);
        return new Finish(w.id(),new Move(w.index(),w.role(),decline,"2","Checked"));
    }
    private Run next(Run r) { return api.complete(r.id(),command(r,0,false)); }

    @Test
    void authorizationAndOptimisticModelVersions() {
        var m = table(key(),500000);
        assertThrows(ResponseStatusException.class, () -> api.publish("wrong", new Publish(m,0)));
        var first = deploy(m,0);
        assertEquals(1,first.version());
        assertThrows(ResponseStatusException.class, () -> deploy(m,0));
        assertEquals("checker",start(first,500000).route());
        assertEquals("manager",start(first,500001).route());
        var later = deploy(table(m.key(),600000),1);
        assertEquals("checker",start(later,500001).route());
        assertThrows(ResponseStatusException.class, () -> start(first,500001));
    }

    @Test
    void newDefinitionsLeaveRunningLoansAndTheirPolicyResultsAlone() {
        var table = table(key(),500000);
        deploy(table,0);
        var loan = loan(key(),table.key());
        var process = deploy(loan,0);
        var initial = start(process,500001);
        assertEquals("manager",initial.route());
        assertEquals(1,initial.policyVersion());
        deploy(table(table.key(),600000),1);
        var updated = deploy(loan,1);
        var second = start(updated,500001);
        assertEquals("checker",second.route());
        assertEquals(2,second.policyVersion());
        var review = next(initial);
        assertEquals("manager",review.tasks().getFirst().role());
        assertEquals(initial.instanceId(),review.instanceId());
        assertEquals(1,review.version());
        assertEquals("Approved",next(review).outcome());
        assertEquals(2,next(next(start(updated,800000))).tasks().getFirst().index());
        assertEquals("Declined",api.complete(second.id(),command(second,0,true)).outcome());
    }

    @Test
    void invalidFormWrongUserAndDuplicateCompletion() {
        var table = table(key(),500000);
        deploy(table,0);
        var r = start(deploy(loan(key(),table.key()),0),170000);
        String id = r.tasks().getFirst().id();
        for (Move bad : List.of(new Move(0,"analyst",false,"invalid","Test"),new Move(0,"checker",false,"2","Test"))) {
            assertThrows(ResponseStatusException.class, () -> api.complete(r.id(),new Finish(id,bad)));
        }
        assertEquals("checker",next(r).tasks().getFirst().role());
        assertThrows(ResponseStatusException.class, () -> next(r));
    }

    @Test
    void caseTasksCanBeCompletedInEitherOrder() {
        var model = new Design(key(),"Investigation",CMMN,"",List.of(
            new Step("Check documents","analyst","","text",0),
            new Step("Review exception","manager","","text",0)),List.of());
        var d = deploy(model,0);
        for (int index : List.of(0,1)) {
            var r = start(d,600000);
            assertEquals(2,r.tasks().size());
            var one = api.complete(r.id(),command(r,index,false));
            assertEquals(1,one.tasks().size());
            assertEquals(1-index,one.tasks().getFirst().index());
            assertEquals("Completed",next(one).outcome());
        }
    }

    @Test
    void trialLeavesNoReleasedModelsOrRuns(@Autowired org.flowable.engine.RepositoryService repository,
                                            @Autowired org.flowable.dmn.api.DmnRepositoryService decisions,
                                            @Autowired org.flowable.cmmn.api.CmmnRepositoryService cases) {
        long processesBefore = repository.createProcessDefinitionQuery().count();
        long tablesBefore = decisions.createDecisionQuery().count();
        long casesBefore = cases.createCaseDefinitionQuery().count();
        var before = api.models();
        var runs = api.runs();
        var table = table(key(),500000);
        var result = trial.evaluate(new Trial(loan(key(),table.key()),table,100000,
            List.of(new Move(0,"analyst",false,"1","OK"))));
        assertEquals("checker",result.run().tasks().getFirst().role());
        var plan = new Design(key(),"Joint review",CMMN,table.key(),List.of(
            new Step("Check documents","policy","","text",0)),List.of());
        var investigation = trial.evaluate(new Trial(plan,table,600000,List.of()));
        assertEquals("manager",investigation.run().tasks().getFirst().role());
        assertEquals(processesBefore,repository.createProcessDefinitionQuery().count());
        assertEquals(tablesBefore,decisions.createDecisionQuery().count());
        assertEquals(casesBefore,cases.createCaseDefinitionQuery().count());
        assertEquals(before,api.models());
        assertEquals(runs,api.runs());
    }

    @Test
    void validationRejectsUnsafeLabelsAndUnorderedLimits(@Autowired WebApplicationContext context) throws Exception {
        var web = MockMvcBuilders.webAppContextSetup(context).build();
        web.perform(post("/api/studio/trial").contentType("application/json").content("""
            {"model":{"kind":"DMN","key":"hello","name":"<invalid>","steps":[],"policy":"","rules":[{"maximum":5000000,"role":"manager"}]},
             "amount":10000,"moves":[]}
            """)).andExpect(status().isBadRequest());
        assertThrows(ResponseStatusException.class, () -> deploy(table(key(),5000000),0));
    }
}
