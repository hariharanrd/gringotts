package com.luna.Gringotts.repository;

import com.luna.Gringotts.records.Expense;
import com.luna.Gringotts.records.Income;
import com.luna.Gringotts.records.Revolving;
import com.luna.Gringotts.records.Saving;
import com.luna.Gringotts.records.SearchCriteria;
import com.luna.Gringotts.records.Transaction;
import com.luna.Gringotts.records.User;
import org.springframework.data.jpa.domain.Specification;

import jakarta.persistence.criteria.*;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.lang.reflect.Field;
import com.fasterxml.jackson.annotation.JsonProperty;

public class TransactionSpecification {

    private static final Set<String> ALLOWED_SEARCH_FIELDS = Set.of(
            "type",
            "description",
            "notes",
            "referenceno",
            "value",
            "transactiontime",
            "createdat",
            "category",
            "category.name",
            "category.id",
            "subcategory",
            "subcategory.name",
            "subcategory.id",
            "item",
            "item.name",
            "item.id",
            "paymentmode",
            "creditcard",
            "creditcard.id",
            "creditcard.nickname",
            "creditcard.name",
            "isin",
            "isgive",
            "closed",
            "group",
            "group.id",
            "group.name",
            "groupcategory",
            "groupcategory.id",
            "groupcategory.name",
            "fundinggoal",
            "fundinggoal.id",
            "fundingloan",
            "fundingloan.id",
            "loan",
            "loan.id",
            "loanpaymenttype",
            "includeinbudget",
            "createdby",
            "scheduleid",
            "imported"
    );

    private static final int MAX_FILTER_DEPTH = 10;

    public static <T extends Transaction> Specification<T> getSpecification(List<SearchCriteria> criteriaList) {
        return (root, query, builder) -> {
            if (criteriaList == null || criteriaList.isEmpty()) {
                return builder.conjunction();
            }
            Predicate combined = buildGroupPredicate(root, builder, criteriaList, 0);
            return combined != null ? combined : builder.conjunction();
        };
    }

    /** Returns a Specification that filters by an optional inclusive date range on transactionTime. */
    public static <T extends Transaction> Specification<T> dateRangeSpecification(LocalDate startDate, LocalDate endDate) {
        return (root, query, builder) -> {
            List<Predicate> predicates = new ArrayList<>();
            if (startDate != null) {
                predicates.add(builder.greaterThanOrEqualTo(
                        root.get("transactionTime"), startDate.atStartOfDay()));
            }
            if (endDate != null) {
                predicates.add(builder.lessThanOrEqualTo(
                        root.get("transactionTime"), endDate.atTime(23, 59, 59, 999999999)));
            }
            return predicates.isEmpty() ? builder.conjunction() : builder.and(predicates.toArray(new Predicate[0]));
        };
    }

    private static Predicate buildGroupPredicate(
            Root<?> root,
            CriteriaBuilder builder,
            List<SearchCriteria> criteriaList,
            int depth) {
        if (criteriaList == null || criteriaList.isEmpty() || depth > MAX_FILTER_DEPTH) {
            return null;
        }

        List<List<Predicate>> orGroups = new ArrayList<>();
        List<Predicate> currentAndGroup = new ArrayList<>();
        boolean hasAnyPredicate = false;

        for (SearchCriteria criteria : criteriaList) {
            if (criteria == null) {
                continue;
            }
            boolean isOrWithPrevious = hasAnyPredicate && "OR".equalsIgnoreCase(criteria.getOperator());

            boolean isGroup = "group".equalsIgnoreCase(criteria.getType()) || criteria.getChildren() != null;
            Predicate pred = isGroup
                    ? buildGroupPredicate(root, builder, criteria.getChildren(), depth + 1)
                    : buildRulePredicate(root, builder, criteria);

            if (pred == null) {
                continue;
            }

            if (isOrWithPrevious && !currentAndGroup.isEmpty()) {
                orGroups.add(currentAndGroup);
                currentAndGroup = new ArrayList<>();
            }
            currentAndGroup.add(pred);
            hasAnyPredicate = true;
        }

        if (!currentAndGroup.isEmpty()) {
            orGroups.add(currentAndGroup);
        }

        if (orGroups.isEmpty()) {
            return null;
        }

        List<Predicate> orPredicates = new ArrayList<>();
        for (List<Predicate> andGroup : orGroups) {
            if (andGroup.size() == 1) {
                orPredicates.add(andGroup.get(0));
            } else {
                orPredicates.add(builder.and(andGroup.toArray(new Predicate[0])));
            }
        }

        if (orPredicates.size() == 1) {
            return orPredicates.get(0);
        }
        return builder.or(orPredicates.toArray(new Predicate[0]));
    }

    @SuppressWarnings({ "unchecked", "rawtypes" })
    private static Predicate buildRulePredicate(Root<?> root, CriteriaBuilder builder, SearchCriteria criteria) {
        try {
            if (criteria.getField() == null || criteria.getCondition() == null) {
                return null;
            }
            String normalizedField = criteria.getField().toLowerCase().replace("_", "");
            if (!ALLOWED_SEARCH_FIELDS.contains(normalizedField)) {
                return null;
            }

            String condition = criteria.getCondition().toLowerCase().replace("_", "");
            boolean isEmpty = condition.equals("isempty") || condition.equals("empty") || condition.equals("isnull");
            boolean isNotEmpty = condition.equals("isnotempty") || condition.equals("notempty") || condition.equals("isnotnull");
            boolean isUnary = isEmpty || isNotEmpty;

            if (!isUnary && (criteria.getValue() == null || criteria.getValue().trim().isEmpty())) {
                return null;
            }

            if (normalizedField.equals("type")) {
                if (isUnary) {
                    return isEmpty ? builder.disjunction() : builder.conjunction();
                }
                Class<? extends Transaction> typeClass = resolveTransactionTypeClass(criteria.getValue());
                if (typeClass != null) {
                    if (condition.equals("eq")) {
                        return builder.equal(root.type(), typeClass);
                    } else if (isNotEqualsCondition(condition)) {
                        return builder.notEqual(root.type(), typeClass);
                    }
                }
                return null;
            }

            if (isUnary) {
                if (criteria.getField().contains(".")) {
                    String[] parts = criteria.getField().split("\\.");
                    Class<?> currentClass = root.getJavaType();
                    String firstPart = resolveFieldName(currentClass, parts[0]);
                    Path<?> assocPath = root.get(firstPart);

                    if (parts.length == 2 && parts[1].equalsIgnoreCase("id")) {
                        return isEmpty ? builder.isNull(assocPath) : builder.isNotNull(assocPath);
                    }

                    Join<?, ?> join = root.join(firstPart, JoinType.LEFT);
                    Path<?> childPath = join.get(resolveFieldName(assocPath.getJavaType(), parts[1]));
                    for (int i = 2; i < parts.length; i++) {
                        childPath = childPath.get(resolveFieldName(childPath.getJavaType(), parts[i]));
                    }
                    if (childPath.getJavaType().equals(String.class)) {
                        if (isEmpty) {
                            return builder.or(
                                    builder.isNull(assocPath),
                                    builder.isNull(childPath),
                                    builder.equal(builder.trim(childPath.as(String.class)), "")
                            );
                        } else {
                            return builder.and(
                                    builder.isNotNull(assocPath),
                                    builder.isNotNull(childPath),
                                    builder.notEqual(builder.trim(childPath.as(String.class)), "")
                            );
                        }
                    } else {
                        return isEmpty ?
                                builder.or(builder.isNull(assocPath), builder.isNull(childPath)) :
                                builder.and(builder.isNotNull(assocPath), builder.isNotNull(childPath));
                    }
                } else {
                    Path<?> path = root.get(resolveFieldName(root.getJavaType(), criteria.getField()));
                    if (path.getJavaType().equals(String.class)) {
                        if (isEmpty) {
                            return builder.or(
                                    builder.isNull(path),
                                    builder.equal(builder.trim(path.as(String.class)), "")
                            );
                        } else {
                            return builder.and(
                                    builder.isNotNull(path),
                                    builder.notEqual(builder.trim(path.as(String.class)), "")
                            );
                        }
                    } else {
                        return isEmpty ? builder.isNull(path) : builder.isNotNull(path);
                    }
                }
            }

            String value = criteria.getValue();
            boolean isNegatedCondition = isNotEqualsCondition(condition) || isNotLikeCondition(condition);

            if (isNegatedCondition && criteria.getField().contains(".")) {
                return buildNegatedNestedPredicate(root, builder, criteria.getField(), condition, value);
            }

            Path<?> path = getPath(root, criteria.getField());
            Class<?> targetType = path.getJavaType();

            if (targetType.equals(LocalDateTime.class)) {
                switch (condition) {
                    case "eq":
                        if (value.length() == 10) {
                            LocalDateTime startOfDay = LocalDateTime.parse(value + "T00:00:00");
                            LocalDateTime endOfDay = LocalDateTime.parse(value + "T23:59:59.999999999");
                            return builder.between((Expression<LocalDateTime>) path, startOfDay, endOfDay);
                        } else {
                            return builder.equal(path, LocalDateTime.parse(value));
                        }
                    case "ne":
                    case "neq":
                    case "noteq":
                    case "notequals":
                        if (value.length() == 10) {
                            LocalDateTime startOfDay = LocalDateTime.parse(value + "T00:00:00");
                            LocalDateTime endOfDay = LocalDateTime.parse(value + "T23:59:59.999999999");
                            return builder.or(
                                    builder.isNull(path),
                                    builder.not(builder.between((Expression<LocalDateTime>) path, startOfDay, endOfDay))
                            );
                        } else {
                            return builder.or(
                                    builder.isNull(path),
                                    builder.notEqual(path, LocalDateTime.parse(value))
                            );
                        }
                    case "gt":
                        LocalDateTime gtTime = value.length() == 10 ? LocalDateTime.parse(value + "T23:59:59.999999999") : LocalDateTime.parse(value);
                        return builder.greaterThan((Expression<LocalDateTime>) path, gtTime);
                    case "ge":
                        LocalDateTime geTime = value.length() == 10 ? LocalDateTime.parse(value + "T00:00:00") : LocalDateTime.parse(value);
                        return builder.greaterThanOrEqualTo((Expression<LocalDateTime>) path, geTime);
                    case "lt":
                        LocalDateTime ltTime = value.length() == 10 ? LocalDateTime.parse(value + "T00:00:00") : LocalDateTime.parse(value);
                        return builder.lessThan((Expression<LocalDateTime>) path, ltTime);
                    case "le":
                        LocalDateTime leTime = value.length() == 10 ? LocalDateTime.parse(value + "T23:59:59.999999999") : LocalDateTime.parse(value);
                        return builder.lessThanOrEqualTo((Expression<LocalDateTime>) path, leTime);
                }
            } else {
                switch (condition) {
                    case "eq":
                        if (normalizedField.equals("imported") && "false".equalsIgnoreCase(value)) {
                            return builder.or(builder.equal(path, false), builder.isNull(path));
                        }
                        return builder.equal(path, castToRequiredType(targetType, value));
                    case "ne":
                    case "neq":
                    case "noteq":
                    case "notequals":
                        if (normalizedField.equals("imported")) {
                            if ("true".equalsIgnoreCase(value)) {
                                return builder.or(builder.equal(path, false), builder.isNull(path));
                            } else if ("false".equalsIgnoreCase(value)) {
                                return builder.equal(path, true);
                            }
                            return builder.or(builder.isNull(path), builder.notEqual(path, castToRequiredType(targetType, value)));
                        }
                        return builder.or(
                                builder.isNull(path),
                                builder.notEqual(path, castToRequiredType(targetType, value))
                        );
                    case "like":
                    case "contains":
                        return builder.like(builder.lower(path.as(String.class)),
                                "%" + value.toLowerCase() + "%");
                    case "notlike":
                    case "notcontains":
                        return builder.or(
                                builder.isNull(path),
                                builder.notLike(builder.lower(path.as(String.class)),
                                        "%" + value.toLowerCase() + "%")
                        );
                    case "gt":
                        return builder.greaterThan((Expression<Comparable>) path,
                                (Comparable) castToRequiredType(targetType, value));
                    case "ge":
                        return builder.greaterThanOrEqualTo((Expression<Comparable>) path,
                                (Comparable) castToRequiredType(targetType, value));
                    case "lt":
                        return builder.lessThan((Expression<Comparable>) path,
                                (Comparable) castToRequiredType(targetType, value));
                    case "le":
                        return builder.lessThanOrEqualTo((Expression<Comparable>) path,
                                (Comparable) castToRequiredType(targetType, value));
                }
            }
        } catch (IllegalArgumentException ignored) {
            // Ignore criteria if the field doesn't exist for the current transaction type
        }
        return null;
    }

    /** Returns a Specification that filters by the owning user. */
    public static <T extends Transaction> Specification<T> userFilter(User user) {
        return (root, query, builder) -> builder.equal(root.get("user"), user);
    }

    /**
     * Builds a combined user-scoped specification:
     * always filters by user, and optionally applies additional criteria.
     */
    public static <T extends Transaction> Specification<T> forUser(
            User user, List<SearchCriteria> criteriaList) {
        Specification<T> spec = userFilter(user);
        if (criteriaList != null && !criteriaList.isEmpty()) {
            spec = spec.and(getSpecification(criteriaList));
        }
        return spec;
    }

    private static boolean isNotEqualsCondition(String condition) {
        return condition.equals("ne") || condition.equals("neq")
                || condition.equals("noteq") || condition.equals("notequals");
    }

    private static boolean isNotLikeCondition(String condition) {
        return condition.equals("notlike") || condition.equals("notcontains");
    }

    private static Class<? extends Transaction> resolveTransactionTypeClass(String value) {
        if (value == null) {
            return null;
        }
        return switch (value.trim().toUpperCase()) {
            case "EXPENSE" -> Expense.class;
            case "INCOME" -> Income.class;
            case "SAVING" -> Saving.class;
            case "REVOLVING" -> Revolving.class;
            default -> null;
        };
    }

    private static Predicate buildNegatedNestedPredicate(
            Root<?> root,
            CriteriaBuilder builder,
            String field,
            String condition,
            String value) {
        String[] parts = field.split("\\.");
        Class<?> currentClass = root.getJavaType();
        String firstPart = resolveFieldName(currentClass, parts[0]);
        Path<?> assocPath = root.get(firstPart);

        if (parts.length == 2 && parts[1].equalsIgnoreCase("id")) {
            Path<?> idPath = assocPath.get(resolveFieldName(assocPath.getJavaType(), parts[1]));
            Object castValue = castToRequiredType(idPath.getJavaType(), value);
            return builder.or(builder.isNull(assocPath), builder.notEqual(idPath, castValue));
        }

        Join<?, ?> join = root.join(firstPart, JoinType.LEFT);
        Path<?> childPath = join.get(resolveFieldName(assocPath.getJavaType(), parts[1]));
        for (int i = 2; i < parts.length; i++) {
            childPath = childPath.get(resolveFieldName(childPath.getJavaType(), parts[i]));
        }

        if (isNotLikeCondition(condition)) {
            return builder.or(
                    builder.isNull(assocPath),
                    builder.isNull(childPath),
                    builder.notLike(builder.lower(childPath.as(String.class)), "%" + value.toLowerCase() + "%")
            );
        }

        Object castValue = castToRequiredType(childPath.getJavaType(), value);
        return builder.or(
                builder.isNull(assocPath),
                builder.isNull(childPath),
                builder.notEqual(childPath, castValue)
        );
    }

    private static Path<?> getPath(Root<?> root, String field) {
        if (field.contains(".")) {
            String[] parts = field.split("\\.");
            Class<?> currentClass = root.getJavaType();
            String resolvedFirstPart = resolveFieldName(currentClass, parts[0]);
            Path<?> path = root.get(resolvedFirstPart);

            for (int i = 1; i < parts.length; i++) {
                currentClass = path.getJavaType();
                String resolvedPart = resolveFieldName(currentClass, parts[i]);
                path = path.get(resolvedPart);
            }
            return path;
        }
        return root.get(resolveFieldName(root.getJavaType(), field));
    }

    private static String resolveFieldName(Class<?> clazz, String fieldName) {
        Class<?> current = clazz;
        String normalizedInput = fieldName.replace("_", "");
        while (current != null && current != Object.class) {
            for (Field field : current.getDeclaredFields()) {
                if (field.isAnnotationPresent(JsonProperty.class)) {
                    String jsonValue = field.getAnnotation(JsonProperty.class).value();
                    if (fieldName.equalsIgnoreCase(jsonValue) || normalizedInput.equalsIgnoreCase(jsonValue.replace("_", ""))) {
                        return field.getName();
                    }
                }
                if (fieldName.equalsIgnoreCase(field.getName()) || normalizedInput.equalsIgnoreCase(field.getName().replace("_", ""))) {
                    return field.getName();
                }
            }
            current = current.getSuperclass();
        }
        return fieldName;
    }

    @SuppressWarnings({ "unchecked", "rawtypes" })
    private static Object castToRequiredType(Class<?> fieldType, String value) {
        try {
            if (fieldType.isAssignableFrom(Double.class) || fieldType.isAssignableFrom(double.class))
                return Double.valueOf(value);
            if (fieldType.isAssignableFrom(Long.class) || fieldType.isAssignableFrom(long.class))
                return Long.valueOf(value);
            if (fieldType.isAssignableFrom(Integer.class) || fieldType.isAssignableFrom(int.class))
                return Integer.valueOf(value);
            if (fieldType.isAssignableFrom(Boolean.class) || fieldType.isAssignableFrom(boolean.class))
                return Boolean.valueOf(value);
            if (fieldType.isAssignableFrom(LocalDateTime.class)) {
                if (value.length() == 10) {
                    return LocalDateTime.parse(value + "T00:00:00");
                }
                return LocalDateTime.parse(value);
            }
            if (Enum.class.isAssignableFrom(fieldType))
                return Enum.valueOf((Class<Enum>) fieldType, value);
        } catch (Exception e) {
            // fallback for parsing failures
        }
        return value;
    }
}

