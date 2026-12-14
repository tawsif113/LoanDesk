package com.tawsif.loandesk;

import jakarta.validation.Valid;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

import static com.tawsif.loandesk.StudioModel.*;
import static org.springframework.http.HttpStatus.*;

@RestController
@RequestMapping("/api/studio")
@Profile("!showcase")
@Transactional
public class StudioApi {
    private final StudioEngine engine;
    private final JdbcClient db;
    private final ObjectMapper json;
    private final String admin;

    StudioApi(StudioEngine engine, JdbcClient db, ObjectMapper json, @Value("${STUDIO_ADMIN_KEY:}") String admin) {
        this.engine = engine;
        this.db = db;
        this.json = json;
        this.admin = admin;
    }

    private Definition find(String key, int version) {
        return db.sql("SELECT payload FROM studio_definition WHERE model_key=? AND revision=?")
            .params(key, version).query(String.class).optional().map(s -> json.readValue(s,Definition.class))
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND,"Model version not found."));
    }

    private Optional<Definition> latest(String key) {
        return db.sql("SELECT payload FROM studio_definition WHERE model_key=? ORDER BY revision DESC LIMIT 1")
            .param(key).query(String.class).optional().map(s -> json.readValue(s,Definition.class));
    }

    private Definition policy(Design design) {
        if (design.policy().isEmpty()) return null;
        Definition policy = latest(design.policy())
            .orElseThrow(() -> new ResponseStatusException(UNPROCESSABLE_CONTENT,"Deploy the decision table first."));
        require(policy.model().kind() == Kind.DMN, "The linked model must be a decision table.");
        return policy;
    }

    @GetMapping("/models")
    public List<Definition> models() {
        return db.sql("SELECT payload FROM studio_definition ORDER BY released_at DESC")
            .query(String.class).list().stream().map(s -> json.readValue(s,Definition.class)).toList();
    }

    @PostMapping("/models")
    public Definition publish(@RequestHeader(value="X-Studio-Key",defaultValue="") String key,
                              @RequestBody @Valid Publish request) {
        if (admin.isBlank()) throw new ResponseStatusException(SERVICE_UNAVAILABLE,"Set STUDIO_ADMIN_KEY before publishing.");
        if (!MessageDigest.isEqual(key.getBytes(StandardCharsets.UTF_8),admin.getBytes(StandardCharsets.UTF_8))) {
            throw new ResponseStatusException(FORBIDDEN,"An administrator key is required.");
        }
        Design model = request.model();
        model.check();
        // Publishing is rare. Serialize first releases as well as competing updates.
        db.sql("LOCK TABLE studio_definition IN SHARE ROW EXCLUSIVE MODE").update();
        var previous = latest(model.key());
        int revision = previous.map(Definition::version).orElse(0);
        if (request.expectedVersion()!=revision) throw new ResponseStatusException(CONFLICT,"Refresh to see the latest version.");
        previous.ifPresent(d -> require(d.model().kind()==model.kind(),"This key belongs to another model type."));
        policy(model);
        Definition d = engine.deploy(model,revision+1,false);
        db.sql("INSERT INTO studio_definition(model_key,revision,payload) VALUES (?,?,?)")
            .params(model.key(),d.version(),json.writeValueAsString(d)).update();
        return d;
    }

    @GetMapping("/runs")
    public List<Run> runs() {
        return db.sql("SELECT payload FROM studio_run ORDER BY updated_at DESC")
            .query(String.class).list().stream().map(s -> json.readValue(s,Run.class)).toList();
    }

    @PostMapping("/runs")
    public Run start(@RequestBody @Valid Start input) {
        // Keep the selected DMN version and the decision executed by key in sync.
        db.sql("LOCK TABLE studio_definition IN SHARE MODE").update();
        Definition model = find(input.key(),input.version());
        if (latest(input.key()).orElseThrow().version()!=input.version())
            throw new ResponseStatusException(CONFLICT,"A newer version is available. Refresh the list.");
        Run run = engine.start(model,policy(model.model()),input.reference().strip(),input.amount());
        db.sql("INSERT INTO studio_run(id,model_key,revision,payload) VALUES (?,?,?,?)")
            .params(run.id(),run.key(),run.version(),json.writeValueAsString(run)).update();
        return run;
    }

    @PostMapping("/runs/{id}/complete")
    public Run complete(@PathVariable String id,@RequestBody @Valid Finish input) {
        Run run = db.sql("SELECT payload FROM studio_run WHERE id=? FOR UPDATE")
            .param(id).query(String.class).optional().map(s -> json.readValue(s,Run.class))
            .orElseThrow(() -> new ResponseStatusException(NOT_FOUND,"Run not found."));
        Design model = find(run.key(),run.version()).model();
        if (run.tasks().isEmpty()) throw new ResponseStatusException(CONFLICT,"This run has ended.");
        Run result = engine.finish(model,run,input.taskId(),input.move());
        db.sql("UPDATE studio_run SET payload=?,updated_at=clock_timestamp() WHERE id=?")
            .params(json.writeValueAsString(result),id).update();
        return result;
    }
}
