package com.tawsif.loandesk;

import com.tawsif.loandesk.ShowcaseApi.Path;
import com.tawsif.loandesk.ShowcaseApi.Step;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

import static com.tawsif.loandesk.ApplicationApi.Action.*;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest(properties = "spring.datasource.url=${TEST_DB_URL:jdbc:postgresql://localhost:5433/loandesk_test}")
@ActiveProfiles("showcase")
class ShowcaseApiTest {
    @Autowired ShowcaseApi showcase;
    @Autowired LoanService service;

    @Test
    void realEngineReplaysThePathAndDiscardsTheTransaction() {
        var before = service.list();
        var steps = List.of(new Step("analyst", RETURN), new Step("officer", RESUBMIT),
            new Step("analyst", VERIFY), new Step("checker", APPROVE));
        var small = showcase.evaluate(new Path(500000, 12, steps));
        var large = showcase.evaluate(new Path(500001, 12, steps));
        assertEquals("approved", small.stage());
        assertNull(small.taskId());
        assertEquals("authorize", large.stage());
        assertNotNull(large.taskId());
        assertNotEquals(small.processId(), large.processId());
        assertThrows(ResponseStatusException.class, () -> showcase.evaluate(
            new Path(500000, 12, List.of(new Step("manager", VERIFY)))));
        assertEquals(before, service.list());
    }

    @Test
    void sharedDataIsUnavailableAndInvalidPathsAreRejected(@Autowired WebApplicationContext context) throws Exception {
        var web = MockMvcBuilders.webAppContextSetup(context).build();
        web.perform(get("/api/studio/models")).andExpect(status().isNotFound());
        web.perform(get("/api/studio/runs")).andExpect(status().isNotFound());
        web.perform(post("/api/studio/models").contentType("application/json").content("{}"))
            .andExpect(status().isNotFound());
        web.perform(get("/api/applications")).andExpect(status().isNotFound());
        web.perform(post("/api/showcase").contentType("application/json")
            .content("""
                {"amount":500001,"months":12,"steps":[],"applicant":"forbidden field"}
                """)).andExpect(status().isBadRequest());
        String steps = String.join(",", java.util.Collections.nCopies(25, """
            {"actor":"analyst","action":"VERIFY"}
            """));
        web.perform(post("/api/showcase").contentType("application/json")
            .content("""
                {"amount":500001,"months":12,"steps":[%s]}
                """.formatted(steps))).andExpect(status().isBadRequest());
    }
}
