package com.tawsif.loandesk;

import com.tawsif.loandesk.ApplicationApi.*;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.UUID;

import static com.tawsif.loandesk.ApplicationApi.Action.*;

@Component
@ConditionalOnProperty(name = "loandesk.seed", havingValue = "true")
public class DemoSeeder implements ApplicationRunner {
    private final LoanService service;

    public DemoSeeder(LoanService service) {
        this.service = service;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        if (!service.list().isEmpty()) return;
        // Take the same route as the UI so every sample has real tasks and history.
        sample("Ayesha Karim", "Home renovation", 450000, 36, VERIFY, APPROVE);
        sample("Rafi Islam", "Business expansion", 920000, 48, VERIFY, APPROVE, APPROVE);
        sample("Sara Khan", "Personal loan", 175000, 24, VERIFY, DECLINE);
        sample("Tanvir Hossain", "Equipment purchase", 710000, 36, VERIFY, APPROVE);
        sample("Sadia Ahmed", "Education", 280000, 18);
        sample("Rehan Kabir", "Working capital", 500000, 24, VERIFY);
        sample("Nusrat Jahan", "Home renovation", 375000, 36, VERIFY, APPROVE);
        sample("Arman Chowdhury", "Vehicle purchase", 850000, 48, VERIFY, APPROVE);
        sample("Farah Rahman", "Education", 320000, 24, RETURN);
        sample("Imran Hasan", "Working capital", 650000, 36, VERIFY);
        sample("Maliha Ahmed", "Home improvement", 240000, 18);
        sample("Adnan Karim", "Business expansion", 1250000, 48, RETURN, RESUBMIT, VERIFY);
    }

    private void sample(String name, String purpose, long amount, int months, Action... path) {
        Detail state = service.submit("officer", new Submission(UUID.randomUUID(), name, purpose, amount, months));
        for (Action action : path) {
            Loan loan = state.loan();
            String role = switch (loan.stage()) {
                case "verify" -> "analyst";
                case "correct" -> "officer";
                case "review" -> "checker";
                case "authorize" -> "manager";
                default -> throw new IllegalStateException("Sample has already ended");
            };
            String note = switch (action) {
                case RETURN -> "Please supply the missing bank statement for October.";
                case RESUBMIT -> "October statement added to the sample file.";
                case VERIFY -> "Identity and income documents checked. File is complete.";
                case APPROVE -> "Checked the proposed amount and term. Approved at this level.";
                case DECLINE -> "The requested term is outside the sample product criteria.";
            };
            state = service.complete(loan.id(), role, new Completion(loan.taskId(), action, note));
        }
    }
}
