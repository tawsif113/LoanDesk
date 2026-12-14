package com.tawsif.loandesk;

import jakarta.validation.Valid;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;
import org.springframework.web.bind.annotation.*;
import static com.tawsif.loandesk.StudioModel.*;

@RestController
@RequestMapping("/api/studio")
public class StudioTrial {
    private final StudioEngine engine;
    StudioTrial(StudioEngine engine) { this.engine = engine; }

    // A trial never commits deployments or cases, even when the public demo replays a path.
    @PostMapping("/trial")
    @Transactional(timeout=20)
    public Result evaluate(@Valid @RequestBody Trial trial) {
        TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
        Design model = trial.model();
        Design table = trial.policy();
        require(table == null ? model.policy().isEmpty() :
            table.kind() == Kind.DMN && table.key().equals(model.policy()), "Select a matching decision table.");
        Definition policy = table == null ? null : engine.deploy(table,1,true);
        Definition definition = engine.deploy(model,1,true);
        Run state = engine.start(definition,policy,"Trial",trial.amount());
        for (Move move : trial.moves()) state = engine.finish(model,state,null,move);
        return new Result(definition,state);
    }
}
