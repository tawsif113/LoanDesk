package com.tawsif.loandesk;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.util.List;
import org.springframework.web.server.ResponseStatusException;
import static org.springframework.http.HttpStatus.*;

public final class StudioModel {
    private StudioModel() {}
    static final String KEY = "[a-z][a-z0-9_]{1,35}";
    static final String ROLE = "officer|analyst|checker|manager";
    // Labels become XML attributes. No markup, expression delimiters or control characters.
    static final String LABEL = "[\\p{L}\\p{M}\\p{N} .,'()/_-]{1,64}";
    public enum Kind { BPMN, DMN, CMMN }
    public record Step(@NotBlank @Pattern(regexp=LABEL) String name,
                       @NotNull @Pattern(regexp=ROLE+"|policy") String role,
                       @NotNull @Pattern(regexp="|"+LABEL) String field,
                       @NotNull @Pattern(regexp="text|number|date") String format,
                       @Min(0) @Max(5000000) int minimum) {}
    public record Band(@Min(10000) @Max(5000000) int maximum, @NotNull @Pattern(regexp=ROLE) String role) {}
    public record Design(@NotNull @Pattern(regexp=KEY) String key, @NotBlank @Pattern(regexp=LABEL) String name,
                         @NotNull Kind kind, @NotNull @Pattern(regexp="|"+KEY) String policy,
                         @NotNull @Size(max=8) List<@NotNull @Valid Step> steps,
                         @NotNull @Size(max=10) List<@NotNull @Valid Band> rules) {
        void check() {
            if (kind == Kind.DMN) {
                require(steps.isEmpty() && policy.isEmpty() && !rules.isEmpty(), "Add a decision row.");
                int last = 0;
                for (Band band : rules) {
                    require(band.maximum > last, "Enter increasing upper limits.");
                    last = band.maximum;
                }
                require(last == 5000000, "The last rule must cover BDT 5,000,000.");
            } else {
                require(rules.isEmpty() && !steps.isEmpty(), "Add at least one task.");
                require(steps.getFirst().minimum == 0, "The first task is required for every amount.");
                require(kind != Kind.CMMN || steps.stream().allMatch(s -> s.minimum == 0),
                    "Case tasks are available together.");
                require(steps.stream().anyMatch(s -> s.role.equals("policy")) == !policy.isEmpty(),
                    "Choose a decision table and assign at least one task to its result.");
                require(steps.stream().map(Step::name).distinct().count() == steps.size(), "Give each task a unique name.");
            }
        }
    }

    public record Definition(Design model, int version, String definitionId, String xml) {}
    public record Work(String id, int index, String role) {}
    public record Move(@Min(0) @Max(7) int index, @NotNull @Pattern(regexp=ROLE) String actor,
                       boolean decline, @NotNull @Size(max=120) String value, @NotBlank @Size(max=400) String note) {}
    public record Entry(Move move, String at) {}
    public record Run(String id, String reference, int amount, String key, int version, String instanceId,
                      String outcome, String route, int policyVersion, List<Work> tasks, List<Entry> history) {}
    public record Publish(@NotNull @Valid Design model, @Min(0) int expectedVersion) {}
    public record Start(@NotNull @Pattern(regexp=KEY) String key, @Min(1) int version,
                        @NotBlank @Size(max=60) String reference, @Min(10000) @Max(5000000) int amount) {}
    public record Finish(@NotBlank @Size(max=80) String taskId, @NotNull @Valid Move move) {}
    public record Trial(@NotNull @Valid Design model, @Valid Design policy, @Min(10000) @Max(5000000) int amount,
                        @NotNull @Size(max=8) List<@NotNull @Valid Move> moves) {}
    public record Result(Definition definition, Run run) {}

    static void require(boolean condition, String message) {
        if (!condition) throw new ResponseStatusException(UNPROCESSABLE_CONTENT, message);
    }
}
