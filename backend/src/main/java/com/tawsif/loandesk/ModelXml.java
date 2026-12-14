package com.tawsif.loandesk;

import static com.tawsif.loandesk.StudioModel.*;

/** Only this compiler creates executable XML. Model authors supply validated data, never expressions. */
final class ModelXml {
    private ModelXml() {}

    static String compile(Design model, String id) {
        model.check();
        return switch (model.kind()) {
            case BPMN -> new ProcessDiagram().draw(model, id);
            case CMMN -> cmmn(model, id);
            case DMN -> dmn(model, id);
        };
    }

    private static String owner(Step step) {
        return step.role().equals("policy") ? "${route}" : step.role();
    }

    private static String dmn(Design m, String id) {
        var xml = new StringBuilder("""
            <definitions xmlns="https://www.omg.org/spec/DMN/20191111/MODEL/" id="definitions" name="LoanDesk" namespace="urn:loandesk">
              <decision id="%s" name="%s">
                <decisionTable id="table" hitPolicy="FIRST">
                  <input id="in" label="Amount (BDT)"><inputExpression id="expr" typeRef="number"><text>amount</text></inputExpression></input>
                  <output id="out" label="Approver" name="route" typeRef="string" />
            """.formatted(id, m.name()));
        int i = 0;
        for (Band row : m.rules()) {
            xml.append("""
                  <rule id="row%1$d"><inputEntry id="limit%1$d"><text>&lt;= %2$d</text></inputEntry>
                  <outputEntry id="role%1$d"><text>"%3$s"</text></outputEntry></rule>
                """.formatted(i++, row.maximum(), row.role()));
        }
        return xml.append("</decisionTable></decision></definitions>").toString();
    }

    private static String cmmn(Design m, String id) {
        var xml = new StringBuilder("""
            <definitions xmlns="http://www.omg.org/spec/CMMN/20151109/MODEL" xmlns:flowable="http://flowable.org/cmmn"
               xmlns:cmmndi="http://www.omg.org/spec/CMMN/20151109/CMMNDI" xmlns:dc="http://www.omg.org/spec/CMMN/20151109/DC"
               targetNamespace="urn:loandesk">
              <case id="%s" name="%s"><casePlanModel id="plan" name="%s">
            """.formatted(id, m.name(), m.name()));
        int n = m.steps().size();
        for (int i = 0; i < n; i++) {
            xml.append("<planItem id=\"item%1$d\" definitionRef=\"task%1$d\"/>\n".formatted(i));
        }
        for (int i = 0; i < n; i++) {
            Step s = m.steps().get(i);
            xml.append("<humanTask id=\"task%d\" name=\"%s\" isBlocking=\"true\" flowable:assignee=\"%s\"/>\n"
                .formatted(i, s.name(), owner(s)));
        }
        xml.append("</casePlanModel></case><cmmndi:CMMNDI><cmmndi:CMMNDiagram id=\"diagram\">");
        xml.append(caseShape("plan", 20, 20, 185 * Math.min(n, 3) + 45, ((n+2)/3)*120 + 60));
        for (int i = 0; i < n; i++) xml.append(caseShape("item"+i, 55 + 185*(i%3), 85 + 120*(i/3), 160, 82));
        return xml.append("</cmmndi:CMMNDiagram></cmmndi:CMMNDI></definitions>").toString();
    }

    private static String caseShape(String id, int x, int y, int w, int h) {
        return """
            <cmmndi:CMMNShape id="shape_%1$s" cmmnElementRef="%1$s"><dc:Bounds x="%2$d" y="%3$d" width="%4$d" height="%5$d"/><cmmndi:CMMNLabel/></cmmndi:CMMNShape>
            """.formatted(id, x,y,w,h);
    }

    private static final class ProcessDiagram {
        final StringBuilder nodes = new StringBuilder();
        final StringBuilder edges = new StringBuilder();
        final StringBuilder shapes = new StringBuilder();
        int seq;

        String draw(Design m, String id) {
            nodes.append("<startEvent id=\"start\"/>");
            shape("start",20,92,36,36);
            String previous = "start";
            int x = 56;
            for (int i=0; i<m.steps().size(); i++) {
                Step s = m.steps().get(i);
                String task = "task"+i;
                String gate = "gate"+i;
                boolean optional = s.minimum() > 0;
                int left = x + (optional ? 178 : 80);
                String from = optional ? gate : task;
                edge(previous, from, previous.startsWith("task") ? "${!decline}" : "", x,110,optional ? left-115 : left,110);
                if (optional) {
                    nodes.append("<exclusiveGateway id=\""+gate+"\" name=\"From "+s.minimum()+"\"/>");
                    shape(gate,left-115,89,42,42);
                    edge(gate, task, "${amount >= "+s.minimum()+"}", left-73,110,left,110);
                }
                nodes.append("<userTask id=\"%s\" name=\"%s\" flowable:assignee=\"%s\"/>\n".formatted(task,s.name(),owner(s)));
                shape(task,left,70,140,80);
                String rejected = "declined"+i;
                nodes.append("<endEvent id=\""+rejected+"\" name=\"Declined\"/>");
                shape(rejected,left+52,220,36,36);
                edge(task,rejected,"${decline}",left+70,150,left+70,220);
                previous = task;
                x = left + 140;
                if (optional) {
                    String merge = "merge"+i;
                    nodes.append("<exclusiveGateway id=\""+merge+"\"/>");
                    shape(merge,x+45,89,42,42);
                    edge(task,merge,"${!decline}",x,110,x+45,110);
                    edge(gate,merge,"${amount < "+s.minimum()+"}",left-94,89,left-94,20,x+66,20,x+66,89);
                    previous = merge;
                    x += 87;
                }
            }
            nodes.append("<endEvent id=\"approved\" name=\"Approved\"/>");
            shape("approved",x+65,92,36,36);
            edge(previous,"approved",previous.startsWith("task") ? "${!decline}" : "",x,110,x+65,110);
            return """
                <definitions xmlns="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:flowable="http://flowable.org/bpmn"
                  xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI"
                  xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" targetNamespace="urn:loandesk">
                  <process id="%1$s" name="%2$s" isExecutable="true">%3$s%4$s</process>
                  <bpmndi:BPMNDiagram id="diagram"><bpmndi:BPMNPlane id="plane" bpmnElement="%1$s">%5$s</bpmndi:BPMNPlane></bpmndi:BPMNDiagram>
                </definitions>
                """.formatted(id,m.name(),nodes,edges,shapes);
        }

        void shape(String id, int x,int y,int w,int h) {
            shapes.append("""
                <bpmndi:BPMNShape id="shape_%1$s" bpmnElement="%1$s"><dc:Bounds x="%2$d" y="%3$d" width="%4$d" height="%5$d"/></bpmndi:BPMNShape>
                """.formatted(id,x,y,w,h));
        }

        void edge(String from, String to, String test, int... points) {
            String id = "f"+(++seq);
            edges.append("<sequenceFlow id=\"%s\" sourceRef=\"%s\" targetRef=\"%s\">".formatted(id,from,to));
            if (!test.isEmpty()) edges.append("<conditionExpression xsi:type=\"tFormalExpression\"><![CDATA["+test+"]]></conditionExpression>");
            edges.append("</sequenceFlow>\n");
            shapes.append("<bpmndi:BPMNEdge id=\"edge_"+id+"\" bpmnElement=\""+id+"\">");
            for (int i=0; i<points.length; i+=2) {
                shapes.append("<di:waypoint x=\""+points[i]+"\" y=\""+points[i+1]+"\"/>");
            }
            shapes.append("</bpmndi:BPMNEdge>\n");
        }
    }
}
