package com.luna.Gringotts.records;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

@JsonIgnoreProperties(ignoreUnknown = true)
public class SearchCriteria {
    private String type; // "rule" (default/null) or "group"
    private String operator; // "AND" (default/null) or "OR" (used when type == "group")
    private List<SearchCriteria> children;

    private String field;
    private String value;
    private String condition;

    public SearchCriteria() {}

    public SearchCriteria(String field, String condition, String value) {
        this.field = field;
        this.condition = condition;
        this.value = value;
    }

    public String getType() {
        return type;
    }

    public void setType(String type) {
        this.type = type;
    }

    public String getOperator() {
        return operator;
    }

    public void setOperator(String operator) {
        this.operator = operator;
    }

    public List<SearchCriteria> getChildren() {
        return children;
    }

    public void setChildren(List<SearchCriteria> children) {
        this.children = children;
    }

    public String getField() {
        return field;
    }

    public void setField(String field) {
        this.field = field;
    }

    public String getValue() {
        return value;
    }

    public void setValue(String value) {
        this.value = value;
    }

    public String getCondition() {
        return condition;
    }

    public void setCondition(String condition) {
        this.condition = condition;
    }
}
