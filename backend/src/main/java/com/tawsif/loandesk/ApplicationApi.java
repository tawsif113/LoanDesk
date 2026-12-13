package com.tawsif.loandesk;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

@RestController
@Profile("!showcase")
@RequestMapping("/api/applications")
public class ApplicationApi {
    public record Submission(
        @NotNull UUID requestId,
        @NotBlank @Size(max = 80) String applicant,
        @NotBlank @Size(max = 120) String purpose,
        @Min(10000) @Max(5000000) long amount,
        @Min(3) @Max(60) int months
    ) {}

    public enum Action { VERIFY, RETURN, RESUBMIT, APPROVE, DECLINE }

    public record Completion(
        @NotBlank @Size(max = 64) String taskId,
        @NotNull Action action,
        @NotBlank @Size(max = 500) String note
    ) {}

    public record Loan(long id, String applicant, String purpose, long amount, int months,
                       Instant submittedAt, String processId, String taskId, String stage) {}

    public record Event(String actor, String action, String note, String nextStage, Instant occurredAt) {}
    public record Detail(Loan loan, List<Event> events) {}

    private final LoanService service;

    public ApplicationApi(LoanService service) {
        this.service = service;
    }

    @GetMapping
    public List<Loan> list() {
        return service.list();
    }

    @GetMapping("/{id}")
    public Detail detail(@PathVariable long id) {
        return service.detail(id);
    }

    @PostMapping
    public Detail submit(@RequestHeader("X-Demo-Role") String role, @Valid @RequestBody Submission input) {
        return service.submit(role, input);
    }

    @PostMapping("/{id}/decisions")
    public Detail decide(@PathVariable long id, @RequestHeader("X-Demo-Role") String role,
                         @Valid @RequestBody Completion input) {
        return service.complete(id, role, input);
    }

    @ExceptionHandler(ResponseStatusException.class)
    ProblemDetail problem(ResponseStatusException error) {
        return ProblemDetail.forStatusAndDetail(error.getStatusCode(), error.getReason());
    }
}
