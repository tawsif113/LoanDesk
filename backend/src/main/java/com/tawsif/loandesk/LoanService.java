package com.tawsif.loandesk;

import com.tawsif.loandesk.ApplicationApi.*;
import org.flowable.engine.RuntimeService;
import org.flowable.engine.TaskService;
import org.flowable.task.api.Task;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.Map;
import java.util.Set;

import static com.tawsif.loandesk.ApplicationApi.Action.*;
import static org.springframework.http.HttpStatus.*;

@Service
@Transactional
public class LoanService {
    private static final String SELECT = """
        SELECT id, applicant, purpose, amount, months, submitted_at, process_id, task_id, stage
        FROM loan_application
        """;

    private static final Map<String, Set<Action>> OPTIONS = Map.of(
        "verify", Set.of(VERIFY, RETURN),
        "correct", Set.of(RESUBMIT),
        "review", Set.of(APPROVE, DECLINE),
        "authorize", Set.of(APPROVE, DECLINE)
    );

    private final JdbcClient db;
    private final RuntimeService runtime;
    private final TaskService tasks;

    public LoanService(JdbcClient db, RuntimeService runtime, TaskService tasks) {
        this.db = db;
        this.runtime = runtime;
        this.tasks = tasks;
    }

    @Transactional(readOnly = true)
    public List<Loan> list() {
        return db.sql(SELECT + " ORDER BY id DESC").query(Loan.class).list();
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public Detail detail(long id) {
        Loan loan = find(id, false);
        var events = db.sql("""
            SELECT actor, action, note, next_stage, occurred_at FROM loan_event
            WHERE loan_id = ? ORDER BY id
            """).param(id).query(Event.class).list();
        return new Detail(loan, events);
    }

    private Loan find(long id, boolean lock) {
        return db.sql(SELECT + " WHERE id = ?" + (lock ? " FOR UPDATE" : ""))
            .param(id).query(Loan.class).optional()
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND, "Application not found."));
    }

    public Detail submit(String role, Submission input) {
        if (!"officer".equals(role)) throw new ResponseStatusException(FORBIDDEN, "Only an officer can submit.");
        String applicant = input.applicant().strip();
        String purpose = input.purpose().strip();
        var inserted = db.sql("""
            INSERT INTO loan_application(request_id, applicant, purpose, amount, months)
            VALUES (?, ?, ?, ?, ?) ON CONFLICT (request_id) DO NOTHING RETURNING id
            """).params(input.requestId(), applicant, purpose, input.amount(), input.months())
            .query(Long.class).optional();

        // A concurrent retry waits on the unique constraint before loading the committed case.
        if (inserted.isEmpty()) {
            Loan previous = db.sql(SELECT + " WHERE request_id = ?").param(input.requestId()).query(Loan.class).single();
            if (!previous.applicant().equals(applicant) || !previous.purpose().equals(purpose)
                    || previous.amount() != input.amount() || previous.months() != input.months()) {
                throw new ResponseStatusException(CONFLICT, "This request ID already belongs to a different application.");
            }
            return detail(previous.id());
        }

        long id = inserted.get();
        var process = runtime.startProcessInstanceByKey("loanOrigination", "LD-" + id, Map.of("amount", input.amount()));
        return record(id, process.getId(), role, "SUBMIT", "Application submitted for verification.", null);
    }

    public Detail complete(long id, String role, Completion input) {
        // Serialize all decisions for one loan. The task ID also protects repeat visits to the same step.
        Loan loan = find(id, true);
        if (loan.taskId() == null || !loan.taskId().equals(input.taskId())) {
            throw new ResponseStatusException(CONFLICT, "This task has changed. Refresh the case and review it again.");
        }
        Task task = current(loan.processId());
        if (task == null || !task.getId().equals(loan.taskId()) || !task.getTaskDefinitionKey().equals(loan.stage())) {
            throw new ResponseStatusException(CONFLICT, "The current workflow task does not match this case.");
        }
        if (!role.equals(task.getAssignee())) {
            throw new ResponseStatusException(FORBIDDEN, "This task belongs to another role.");
        }
        var action = input.action();
        if (!OPTIONS.getOrDefault(task.getTaskDefinitionKey(), Set.of()).contains(action)) {
            throw new ResponseStatusException(UNPROCESSABLE_CONTENT, "That action is not available at this step.");
        }
        tasks.complete(task.getId(), Map.of("decision", action.name()));
        return record(id, loan.processId(), role, action.name(), input.note().strip(), task.getId());
    }

    private Task current(String processId) {
        return tasks.createTaskQuery().processInstanceId(processId).active().singleResult();
    }

    private Detail record(long id, String processId, String role, String action, String note, String oldTask) {
        Task next = current(processId);
        String stage;
        if (next != null) {
            stage = next.getTaskDefinitionKey();
        } else {
            if (runtime.createProcessInstanceQuery().processInstanceId(processId).count() != 0) {
                throw new IllegalStateException("A running case must have exactly one user task");
            }
            stage = switch (action) {
                case "APPROVE" -> "approved";
                case "DECLINE" -> "declined";
                default -> throw new IllegalStateException("Unexpected process termination");
            };
        }
        db.sql("UPDATE loan_application SET process_id = ?, task_id = ?, stage = ? WHERE id = ?")
            .params(processId, next == null ? null : next.getId(), stage, id).update();
        db.sql("""
            INSERT INTO loan_event(loan_id, actor, action, note, completed_task, next_stage)
            VALUES (?, ?, ?, ?, ?, ?)
            """).params(id, role, action, note, oldTask, stage).update();
        return detail(id);
    }
}
