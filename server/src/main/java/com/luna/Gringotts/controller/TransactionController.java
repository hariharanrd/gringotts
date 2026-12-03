package com.luna.Gringotts.controller;


import com.luna.Gringotts.parsers.APayCCStatementParser;
import com.luna.Gringotts.parsers.HDFCCCStatementParser;
import com.luna.Gringotts.parsers.HDFCStatementParser;
import com.luna.Gringotts.parsers.StatementParser;
import com.luna.Gringotts.records.Expense;
import com.luna.Gringotts.records.Income;
import com.luna.Gringotts.records.Saving;
import com.luna.Gringotts.records.Revolving;
import com.luna.Gringotts.records.Transaction;
import com.luna.Gringotts.records.User;
import com.luna.Gringotts.records.TimeRange;
import com.luna.Gringotts.services.TransactionService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.http.ResponseEntity;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.File;
import java.io.IOException;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.ArrayList;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.logging.Level;
import java.util.logging.Logger;

@RestController
@RequestMapping("/api/v1")
public class TransactionController {

    private static final Logger LOGGER = Logger.getLogger(TransactionController.class.getName());

    @Autowired
    private TransactionService transactionService;

    @Autowired
    private com.luna.Gringotts.services.ExportService exportService;

    @Autowired
    private com.luna.Gringotts.services.ImportService importService;

    @Autowired
    private com.luna.Gringotts.repository.ImportJobRepository importJobRepository;

    @Autowired
    private com.luna.Gringotts.services.IAMService iamService;

    private final ObjectMapper objectMapper = new ObjectMapper();

    private List<com.luna.Gringotts.records.SearchCriteria> parseFilters(String filtersJson) {
        if (filtersJson == null || filtersJson.trim().isEmpty()) {
            return new ArrayList<>();
        }
        try {
            String trimmed = filtersJson.trim();
            if (trimmed.startsWith("{")) {
                com.luna.Gringotts.records.SearchCriteria rootGroup = objectMapper.readValue(
                        trimmed, com.luna.Gringotts.records.SearchCriteria.class);
                return rootGroup != null ? List.of(rootGroup) : new ArrayList<>();
            }
            return objectMapper.readValue(trimmed, new TypeReference<List<com.luna.Gringotts.records.SearchCriteria>>() {});
        } catch (Exception e) {
            LOGGER.log(Level.WARNING, "Failed to parse filters: " + filtersJson, e);
            return new ArrayList<>();
        }
    }

    private java.time.LocalDate parseOptionalDate(String dateStr) {
        if (dateStr == null || dateStr.trim().isEmpty()) {
            return null;
        }
        try {
            return java.time.LocalDate.parse(dateStr.trim());
        } catch (Exception e) {
            return null;
        }
    }
    private Pageable createPageable(int page, int size, String direction, String sortBy) {
        Sort.Direction sortDirection = "ASC".equalsIgnoreCase(direction) ? Sort.Direction.ASC : Sort.Direction.DESC;
        String sortProperty = ("createdAt".equalsIgnoreCase(sortBy) || "created_at".equalsIgnoreCase(sortBy) || "createdTime".equalsIgnoreCase(sortBy))
                ? "createdAt"
                : "transactionTime";
        return PageRequest.of(page - 1, size, Sort.by(sortDirection, sortProperty, "id"));
    }

    @GetMapping("/summary")
    public ResponseEntity<Map<String, Object>> getSummary(
            @RequestParam(value = "range", defaultValue = "LAST_30_DAYS") TimeRange range,
            @RequestParam(value = "mode", required = false, defaultValue = "CONSUMPTION") String mode) {
        Map<String, Object> summary = transactionService.getSummary(range, mode);
        return ResponseEntity.ok(summary);
    }

    @GetMapping("/transactions")
    public ResponseEntity<Map<String, Object>> getTransactions(
            @RequestParam("page") int page,
            @RequestParam(value = "size", defaultValue = "10") int size,
            @RequestParam(value = "filters", required = false) String filtersJson,
            @RequestParam(value = "startDate", required = false) String startDateStr,
            @RequestParam(value = "endDate", required = false) String endDateStr,
            @RequestParam(value = "direction", defaultValue = "DESC") String direction,
            @RequestParam(value = "sortBy", defaultValue = "transactionTime") String sortBy) {
        Pageable pageable = createPageable(page, size, direction, sortBy);
        List<com.luna.Gringotts.records.SearchCriteria> filters = parseFilters(filtersJson);
        Page<Transaction> result = transactionService.getTransactions(
                filters, parseOptionalDate(startDateStr), parseOptionalDate(endDateStr), pageable);
        HashMap<String, Object> map = new HashMap<>();
        map.put("data", result.getContent());
        map.put("total_count", result.getTotalElements());
        map.put("page", pageable.getPageNumber() + 1);
        map.put("has_more", result.hasNext());
        return ResponseEntity.ok(map);
    }

    @GetMapping("/transactions/export")
    public ResponseEntity<byte[]> exportTransactions(
            @RequestParam("format") String format,
            @RequestParam(value = "type", defaultValue = "all") String type,
            @RequestParam(value = "startDate", required = false) String startDateStr,
            @RequestParam(value = "endDate", required = false) String endDateStr,
            @RequestParam(value = "filters", required = false) String filtersJson,
            @RequestParam(value = "page", required = false) Integer page,
            @RequestParam(value = "size", required = false) Integer size,
            @RequestParam(value = "direction", defaultValue = "DESC") String direction,
            @RequestParam(value = "sortBy", defaultValue = "transactionTime") String sortBy) {

        if (!"csv".equalsIgnoreCase(format) && !"xlsx".equalsIgnoreCase(format)) {
            return ResponseEntity.badRequest().body("Invalid format. Must be csv or xlsx".getBytes());
        }

        java.time.LocalDate startDate = null;
        java.time.LocalDate endDate = null;
        try {
            if (startDateStr != null && !startDateStr.trim().isEmpty()) {
                startDate = java.time.LocalDate.parse(startDateStr);
            }
            if (endDateStr != null && !endDateStr.trim().isEmpty()) {
                endDate = java.time.LocalDate.parse(endDateStr);
            }
        } catch (Exception e) {
            return ResponseEntity.badRequest().body("Invalid date format. Must be YYYY-MM-DD".getBytes());
        }

        List<com.luna.Gringotts.records.SearchCriteria> filters = parseFilters(filtersJson);
        List<Transaction> transactions = transactionService.getTransactionsForExport(type, startDate, endDate, filters, page, size, direction, sortBy);

        byte[] fileBytes;
        String contentType;
        String filename;

        String dateStr = java.time.LocalDate.now().toString();
        if ("csv".equalsIgnoreCase(format)) {
            fileBytes = exportService.exportAsCsv(transactions);
            contentType = "text/csv; charset=UTF-8";
            filename = "transactions_" + dateStr + ".csv";
        } else {
            fileBytes = exportService.exportAsXlsx(transactions);
            contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
            filename = "transactions_" + dateStr + ".xlsx";
        }

        return ResponseEntity.ok()
                .header("Content-Disposition", "attachment; filename=\"" + filename + "\"")
                .header("Content-Type", contentType)
                .body(fileBytes);
    }

    @GetMapping("/expenses")
    public ResponseEntity<Map<String, Object>> getExpenses(
            @RequestParam("page") int page,
            @RequestParam(value = "size", defaultValue = "10") int size,
            @RequestParam(value = "filters", required = false) String filtersJson,
            @RequestParam(value = "startDate", required = false) String startDateStr,
            @RequestParam(value = "endDate", required = false) String endDateStr,
            @RequestParam(value = "direction", defaultValue = "DESC") String direction,
            @RequestParam(value = "sortBy", defaultValue = "transactionTime") String sortBy){
        Pageable pageable = createPageable(page, size, direction, sortBy);
        List<com.luna.Gringotts.records.SearchCriteria> filters = parseFilters(filtersJson);
        Page<Expense> result = transactionService.getExpenses(
                filters, parseOptionalDate(startDateStr), parseOptionalDate(endDateStr), pageable);
        HashMap<String,Object> map = new HashMap<>();
        map.put("data",result.getContent());
        map.put("total_count",result.getTotalElements());
        map.put("page",pageable.getPageNumber()+1);
        map.put("has_more",result.hasNext());
        return ResponseEntity.ok(map);
    }

    @GetMapping("/expenses/{id}")
    public ResponseEntity<Expense> getExpenseById(@PathVariable Long id) {
        Expense expense = transactionService.getExpenseById(id);
        if (expense == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(expense);
    }

    @GetMapping("/incomes/{id}")
    public ResponseEntity<Income> getIncomeById(@PathVariable Long id) {
        Income income = transactionService.getIncomeById(id);
        if (income == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(income);
    }

    @GetMapping("/savings/{id}")
    public ResponseEntity<Saving> getSavingById(@PathVariable Long id) {
        Saving saving = transactionService.getSavingById(id);
        if (saving == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(saving);
    }

    @PostMapping("/expenses")
    public ResponseEntity<Map<String,Object>> addExpense(@RequestBody Expense expense) {
        transactionService.saveExpense(expense);
        return ResponseEntity.ok(Map.of("data", expense));
    }

    @PutMapping("/expenses/{id}")
    @Transactional
    public ResponseEntity<Map<String,Object>> updateExpense(@PathVariable Long id, @RequestBody Expense expense) {
        Expense saved = transactionService.updateToExpense(id, expense);
        return ResponseEntity.ok(Map.of("data", saved));
    }

    @GetMapping("/incomes")
    public ResponseEntity<Map<String, Object>> getIncomes(
            @RequestParam("page") int page,
            @RequestParam(value = "size", defaultValue = "10") int size,
            @RequestParam(value = "filters", required = false) String filtersJson,
            @RequestParam(value = "startDate", required = false) String startDateStr,
            @RequestParam(value = "endDate", required = false) String endDateStr,
            @RequestParam(value = "direction", defaultValue = "DESC") String direction,
            @RequestParam(value = "sortBy", defaultValue = "transactionTime") String sortBy) {
        Pageable pageable = createPageable(page, size, direction, sortBy);
        List<com.luna.Gringotts.records.SearchCriteria> filters = parseFilters(filtersJson);
        Page<Income> result = transactionService.getIncomes(
                filters, parseOptionalDate(startDateStr), parseOptionalDate(endDateStr), pageable);
        HashMap<String, Object> map = new HashMap<>();
        map.put("data", result.getContent());
        map.put("total_count", result.getTotalElements());
        map.put("page", pageable.getPageNumber() + 1);
        map.put("has_more", result.hasNext());
        return ResponseEntity.ok(map);
    }

    @PostMapping("/incomes")
    public ResponseEntity<Map<String,Object>> addIncome(@RequestBody Income income) {
        transactionService.saveIncome(income);
        return ResponseEntity.ok(Map.of("data", income));
    }

    @PutMapping("/incomes/{id}")
    @Transactional
    public ResponseEntity<Map<String,Object>> updateIncome(@PathVariable Long id, @RequestBody Income income) {
        Income saved = transactionService.updateToIncome(id, income);
        return ResponseEntity.ok(Map.of("data", saved));
    }

    @GetMapping("/savings")
    public ResponseEntity<Map<String, Object>> getSavings(
            @RequestParam("page") int page,
            @RequestParam(value = "size", defaultValue = "10") int size,
            @RequestParam(value = "filters", required = false) String filtersJson,
            @RequestParam(value = "startDate", required = false) String startDateStr,
            @RequestParam(value = "endDate", required = false) String endDateStr,
            @RequestParam(value = "direction", defaultValue = "DESC") String direction,
            @RequestParam(value = "sortBy", defaultValue = "transactionTime") String sortBy) {
        Pageable pageable = createPageable(page, size, direction, sortBy);
        List<com.luna.Gringotts.records.SearchCriteria> filters = parseFilters(filtersJson);
        Page<Saving> result = transactionService.getSavings(
                filters, parseOptionalDate(startDateStr), parseOptionalDate(endDateStr), pageable);
        HashMap<String, Object> map = new HashMap<>();
        map.put("data", result.getContent());
        map.put("total_count", result.getTotalElements());
        map.put("page", pageable.getPageNumber() + 1);
        map.put("has_more", result.hasNext());
        return ResponseEntity.ok(map);
    }

    @PostMapping("/savings")
    public ResponseEntity<Map<String,Object>> addSaving(@RequestBody Saving saving) {
        transactionService.saveSaving(saving);
        return ResponseEntity.ok(Map.of("data", saving));
    }

    @PutMapping("/savings/{id}")
    @Transactional
    public ResponseEntity<Map<String,Object>> updateSaving(@PathVariable Long id, @RequestBody Saving saving) {
        Saving saved = transactionService.updateToSaving(id, saving);
        return ResponseEntity.ok(Map.of("data", saved));
    }

    @GetMapping("/revolvings")
    public ResponseEntity<Map<String, Object>> getRevolvings(
            @RequestParam("page") int page,
            @RequestParam(value = "size", defaultValue = "10") int size,
            @RequestParam(value = "filters", required = false) String filtersJson,
            @RequestParam(value = "startDate", required = false) String startDateStr,
            @RequestParam(value = "endDate", required = false) String endDateStr,
            @RequestParam(value = "direction", defaultValue = "DESC") String direction,
            @RequestParam(value = "sortBy", defaultValue = "transactionTime") String sortBy) {
        Pageable pageable = createPageable(page, size, direction, sortBy);
        List<com.luna.Gringotts.records.SearchCriteria> filters = parseFilters(filtersJson);
        Page<Revolving> result = transactionService.getRevolvings(
                filters, parseOptionalDate(startDateStr), parseOptionalDate(endDateStr), pageable);
        HashMap<String, Object> map = new HashMap<>();
        map.put("data", result.getContent());
        map.put("total_count", result.getTotalElements());
        map.put("page", pageable.getPageNumber() + 1);
        map.put("has_more", result.hasNext());
        return ResponseEntity.ok(map);
    }

    @GetMapping("/revolvings/{id}")
    public ResponseEntity<Revolving> getRevolvingById(@PathVariable Long id) {
        Revolving revolving = transactionService.getRevolvingById(id);
        if (revolving == null) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(revolving);
    }

    @PostMapping("/revolvings")
    public ResponseEntity<Map<String,Object>> addRevolving(@RequestBody Revolving revolving) {
        transactionService.saveRevolving(revolving);
        return ResponseEntity.ok(Map.of("data", revolving));
    }

    @PutMapping("/revolvings/{id}")
    @Transactional
    public ResponseEntity<Map<String,Object>> updateRevolving(@PathVariable Long id, @RequestBody Revolving revolving) {
        Revolving saved = transactionService.updateToRevolving(id, revolving);
        return ResponseEntity.ok(Map.of("data", saved));
    }


    @PutMapping("/transactions")
    public ResponseEntity<Map<String, String>> bulkUpdate(
            @RequestParam("ids") List<Long> transactionIds,
            @RequestBody Map<String, Object> fields) {
        transactionService.bulkUpdateFields(transactionIds, fields);
        return ResponseEntity.ok(Map.of("status", "success"));
    }

    @DeleteMapping("/transactions/{id}")
    public ResponseEntity<Void> deleteTransaction(@PathVariable Long id) {
        transactionService.deleteTransaction(id);
        return ResponseEntity.ok().build();
    }

    @DeleteMapping("/transactions")
    public ResponseEntity<Map<String, String>> bulkDelete(@RequestParam("ids") List<Long> transactionIds) {
        transactionService.bulkDelete(transactionIds);
        return ResponseEntity.ok(Map.of("status", "success"));
    }

    @PostMapping("/upload")
    public ResponseEntity<Map<String, String>> uploadFile(@RequestParam("file") MultipartFile file, @RequestParam("type") String type) {
        if (file.isEmpty()) {
            return ResponseEntity.badRequest().body(Map.of("status", "error", "message", "File is empty"));
        }

        try {
            File tempFile = File.createTempFile("upload", file.getOriginalFilename());
            file.transferTo(tempFile);

            StatementParser parser;
            if ("HDFC".equalsIgnoreCase(type)) {
                parser = new HDFCStatementParser(tempFile.getAbsolutePath());
            } else if ("APayCC".equalsIgnoreCase(type)) {
                parser = new APayCCStatementParser(tempFile.getAbsolutePath());
            } else if ("HDFCCC".equalsIgnoreCase(type)) {
                parser = new HDFCCCStatementParser(tempFile.getAbsolutePath());
            } else {
                return ResponseEntity.badRequest().body(Map.of("status", "error", "message", "Invalid type"));
            }

            parser.parseStatement();
            List<Transaction> transactions = parser.getTransactions();
            transactionService.saveTransactions(transactions);

            if (!tempFile.delete()) {
                LOGGER.log(Level.WARNING, "Failed to delete temp file: {0}", tempFile.getAbsolutePath());
            }

            return ResponseEntity.ok(Map.of("status", "success", "message", "Transactions imported successfully"));

        } catch (IOException e) {
            return ResponseEntity.internalServerError().body(Map.of("status", "error", "message", "Failed to upload file"));
        } catch (Exception e) {
            return ResponseEntity.internalServerError().body(Map.of("status", "error", "message", "Failed to parse file: " + e.getMessage()));
        }
    }

    @PostMapping("/transactions/import/preview")
    public ResponseEntity<Map<String, Object>> previewImportFile(@RequestParam("file") MultipartFile file) {
        try {
            Map<String, Object> preview = importService.previewFile(file);
            return ResponseEntity.ok(Map.of("data", preview));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("status", "error", "message", e.getMessage()));
        }
    }

    @PostMapping("/transactions/import")
    public ResponseEntity<Map<String, Object>> submitImport(
            @RequestParam("file") MultipartFile file,
            @RequestParam("strategy") String strategy,
            @RequestParam("columnMapping") String columnMappingJson) {
        try {
            User user = iamService.getCurrentUser();
            if (user == null) {
                return ResponseEntity.status(403).build();
            }
            com.luna.Gringotts.records.ImportJob job = importService.submitImportJob(file, strategy, columnMappingJson, user);
            return ResponseEntity.ok(Map.of("data", Map.of("job_id", job.getId(), "status", job.getStatus().name())));
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(Map.of("status", "error", "message", e.getMessage()));
        }
    }

    @GetMapping("/transactions/import/{jobId}/status")
    public ResponseEntity<Map<String, Object>> getImportStatus(@PathVariable Long jobId) {
        User user = iamService.getCurrentUser();
        if (user == null) {
            return ResponseEntity.status(403).build();
        }
        Optional<com.luna.Gringotts.records.ImportJob> jobOpt = importJobRepository.findByIdAndUser(jobId, user);
        if (jobOpt.isEmpty()) {
            return ResponseEntity.notFound().build();
        }
        return ResponseEntity.ok(Map.of("data", jobOpt.get()));
    }

    @GetMapping("/transactions/import/history")
    public ResponseEntity<Map<String, Object>> getImportHistory() {
        User user = iamService.getCurrentUser();
        if (user == null) {
            return ResponseEntity.status(403).build();
        }
        List<com.luna.Gringotts.records.ImportJob> history = importJobRepository.findByUserOrderByCreatedAtDesc(user);
        return ResponseEntity.ok(Map.of("data", history, "total_count", history.size()));
    }
}
