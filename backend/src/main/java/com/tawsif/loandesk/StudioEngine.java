package com.tawsif.loandesk;

import org.flowable.cmmn.api.*;
import org.flowable.dmn.api.*;
import org.flowable.engine.*;
import org.flowable.task.api.Task;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;

import java.time.*;
import java.util.*;

import static com.tawsif.loandesk.StudioModel.*;
import static org.springframework.http.HttpStatus.*;

@Component
public class StudioEngine {
    private final RepositoryService processes;
    private final RuntimeService runtime;
    private final TaskService tasks;
    private final DmnRepositoryService tables;
    private final DmnDecisionService decisions;
    private final CmmnRepositoryService cases;
    private final CmmnRuntimeService caseRuntime;
    private final CmmnTaskService caseTasks;

    public StudioEngine(RepositoryService processes, RuntimeService runtime, TaskService tasks,
                        DmnRepositoryService tables, DmnDecisionService decisions, CmmnRepositoryService cases,
                        CmmnRuntimeService caseRuntime, CmmnTaskService caseTasks) {
        this.processes = processes;
        this.runtime = runtime;
        this.tasks = tasks;
        this.tables = tables;
        this.decisions = decisions;
        this.cases = cases;
        this.caseRuntime = caseRuntime;
        this.caseTasks = caseTasks;
    }

    Definition deploy(Design m, int version, boolean trial) {
        String key = trial ? "demo_" + UUID.randomUUID().toString().replace("-", "") : "ld_" + m.key();
        String xml = ModelXml.compile(m, key);
        String id = switch (m.kind()) {
            case BPMN -> {
                String deployment = processes.createDeployment().name(m.name()).addString(key+".bpmn20.xml",xml).deploy().getId();
                yield processes.createProcessDefinitionQuery().deploymentId(deployment).singleResult().getId();
            }
            case DMN -> {
                String deployment = tables.createDeployment().name(m.name()).addString(key+".dmn",xml).deploy().getId();
                yield tables.createDecisionQuery().deploymentId(deployment).singleResult().getId();
            }
            case CMMN -> {
                String deployment = cases.createDeployment().name(m.name()).addString(key+".cmmn",xml).deploy().getId();
                yield cases.createCaseDefinitionQuery().deploymentId(deployment).singleResult().getId();
            }
        };
        return new Definition(m,version,id,xml);
    }

    private String decision(Definition table, int amount) {
        var d = tables.createDecisionQuery().decisionId(table.definitionId()).singleResult();
        var result = decisions.createExecuteDecisionBuilder().decisionKey(d.getKey())
            .variable("amount",amount).executeDecisionWithSingleResult();
        String role = String.valueOf(result.get("route"));
        require(role.matches(ROLE), "The table did not select an approver.");
        return role;
    }

    Run start(Definition d, Definition policy, String reference, int amount) {
        var model = d.model();
        if (model.kind() == Kind.DMN) policy = d;
        String route = policy == null ? "" : decision(policy,amount);
        String id = UUID.randomUUID().toString();
        var variables = Map.<String,Object>of("amount",amount,"route",route);
        String instance = switch (model.kind()) {
            case BPMN -> runtime.startProcessInstanceById(d.definitionId(),id,variables).getId();
            case CMMN -> caseRuntime.createCaseInstanceBuilder().caseDefinitionId(d.definitionId())
                .businessKey(id).variables(variables).start().getId();
            case DMN -> "";
        };
        var work = active(model,instance);
        require(model.kind()==Kind.DMN || !work.isEmpty(), "The model has no active tasks.");
        return new Run(id,reference,amount,model.key(),d.version(),instance,
            model.kind()==Kind.DMN ? "Evaluated" : "In progress",route,
            policy==null ? 0 : policy.version(),work,List.of());
    }

    private List<Work> active(Design model, String instance) {
        List<Task> active = switch (model.kind()) {
            case BPMN -> tasks.createTaskQuery().processInstanceId(instance).active().list();
            case CMMN -> caseTasks.createTaskQuery().caseInstanceId(instance).active().list();
            case DMN -> List.of();
        };
        return active.stream().map(task -> {
            int index = Integer.parseInt(task.getTaskDefinitionKey().substring(4));
            return new Work(task.getId(),index,task.getAssignee());
        }).sorted(Comparator.comparingInt(Work::index)).toList();
    }

    Run finish(Design model, Run run, String taskId, Move move) {
        Work work = active(model,run.instanceId()).stream().filter(w -> w.index() == move.index()
            && (taskId == null || w.id().equals(taskId))).findFirst()
            .orElseThrow(() -> new ResponseStatusException(CONFLICT,"Task already handled or unavailable. Refresh the run."));
        if (!work.role().equals(move.actor())) throw new ResponseStatusException(FORBIDDEN,"Switch to the assigned role.");
        Step step = model.steps().get(work.index());
        if (!step.field().isBlank()) {
            require(!move.value().isBlank(), "Complete the required field.");
            if (step.format().equals("number")) require(move.value().matches("-?[0-9]+([.][0-9]+)?"), "Enter a number.");
            if (step.format().equals("date")) {
                try { LocalDate.parse(move.value()); }
                catch (DateTimeException invalid) { throw new ResponseStatusException(UNPROCESSABLE_CONTENT,"Enter a date."); }
            }
        }
        Map<String,Object> variables = Map.of("decline",move.decline(),"answer"+work.index(),move.value());
        if (model.kind() == Kind.CMMN) {
            require(!move.decline(),"Complete all case tasks.");
            caseTasks.complete(work.id(),variables);
        } else {
            tasks.complete(work.id(),variables);
        }
        List<Work> next = active(model,run.instanceId());
        String outcome = "In progress";
        if (next.isEmpty()) {
            boolean ended = model.kind()==Kind.CMMN
                ? caseRuntime.createCaseInstanceQuery().caseInstanceId(run.instanceId()).count()==0
                : runtime.createProcessInstanceQuery().processInstanceId(run.instanceId()).count()==0;
            require(ended,"Instance is waiting without an active task.");
            outcome = model.kind()==Kind.CMMN ? "Completed" : move.decline() ? "Declined" : "Approved";
        }
        var log = new ArrayList<>(run.history());
        log.add(new Entry(move,Instant.now().toString()));
        return new Run(run.id(),run.reference(),run.amount(),run.key(),run.version(),run.instanceId(),outcome,
            run.route(),run.policyVersion(),next,List.copyOf(log));
    }
}
