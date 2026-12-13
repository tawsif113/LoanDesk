package com.tawsif.loandesk;

import com.tawsif.loandesk.ApplicationApi.*;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import org.springframework.context.annotation.Profile;
import org.springframework.http.ProblemDetail;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.interceptor.TransactionAspectSupport;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;
import java.util.UUID;

@RestController
@Profile("showcase")
@RequestMapping("/api/showcase")
public class ShowcaseApi {
    public record Step(@NotNull @Pattern(regexp = "officer|analyst|checker|manager") String actor,
                       @NotNull Action action) {}
    public record Path(@Min(10000) @Max(5000000) long amount, @Min(3) @Max(60) int months,
                       @NotNull @Size(max = 24) List<@NotNull @Valid Step> steps) {}
    public record Result(String stage, String processId, String taskId) {}

    private final LoanService service;

    public ShowcaseApi(LoanService service) {
        this.service = service;
    }

    @GetMapping
    public String status() {
        return "LoanDesk showcase";
    }

    // Each tab has its own case history. Rebuild only the selected path against the
    // actual BPMN definition, so any container can serve the next request.
    @PostMapping
    @Transactional(timeout = 15)
    public Result evaluate(@Valid @RequestBody Path path) {
        TransactionAspectSupport.currentTransactionStatus().setRollbackOnly();
        Loan loan = service.submit("officer", new Submission(UUID.randomUUID(),
            "Demo", "Sample", path.amount(), path.months())).loan();
        for (Step step : path.steps()) {
            loan = service.complete(loan.id(), step.actor(),
                new Completion(loan.taskId(), step.action(), "Demo step")).loan();
        }
        return new Result(loan.stage(), loan.processId(), loan.taskId());
    }

    @ExceptionHandler(ResponseStatusException.class)
    ProblemDetail problem(ResponseStatusException error) {
        return ProblemDetail.forStatusAndDetail(error.getStatusCode(), error.getReason());
    }
}
