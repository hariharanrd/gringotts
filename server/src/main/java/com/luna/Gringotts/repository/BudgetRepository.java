package com.luna.Gringotts.repository;

import com.luna.Gringotts.records.Budget;
import com.luna.Gringotts.records.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface BudgetRepository extends JpaRepository<Budget, Long> {

    Optional<Budget> findByIdAndUser(Long id, User user);

    List<Budget> findAllByIsMasterTrueAndUserOrderByEffectiveYearDescEffectiveMonthDesc(User user);

    Optional<Budget> findByIsMasterTrueAndEffectiveMonthAndEffectiveYearAndUser(
            int effectiveMonth, int effectiveYear, User user);

    @Query("""
        SELECT b FROM Budget b
        WHERE b.user = :user AND b.isMaster = true
          AND (b.effectiveYear < :year OR (b.effectiveYear = :year AND b.effectiveMonth <= :month))
        ORDER BY b.effectiveYear DESC, b.effectiveMonth DESC
    """)
    List<Budget> findMastersEffectiveUpToPeriod(
            @Param("user") User user,
            @Param("month") int month,
            @Param("year") int year);

    Optional<Budget> findByIsMasterFalseAndMonthAndYearAndUser(int month, int year, User user);

    List<Budget> findAllByIsMasterFalseAndUserOrderByYearDescMonthDesc(User user);
    List<Budget> findAllByUser(User user);
    void deleteByUser(User user);
}
