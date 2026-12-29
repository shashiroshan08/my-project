import { describe, expect, it } from "vitest";
import {
  buildDueDateString,
  deriveBillCycleStatus,
  diffDaysYmd,
  getDaysInMonth,
  isMonthEligibleForAutoGeneration,
  isValidDateYmd,
  resolveEffectiveStartMonth,
  shiftBillingMonth,
} from "@/lib/bills/dates";
import { recurringBillInputSchema, updateRecurringBillSchema } from "@/features/bills/schemas";

describe("recurring bill dates (IST date-only)", () => {
  it("clamps day 31 dynamically across months and leap years", () => {
    expect(getDaysInMonth("2027-01")).toBe(31);
    expect(buildDueDateString("2027-01", 31)).toBe("2027-01-31");
    expect(buildDueDateString("2027-02", 31)).toBe("2027-02-28");
    expect(buildDueDateString("2028-02", 31)).toBe("2028-02-29");
    expect(buildDueDateString("2027-04", 31)).toBe("2027-04-30");
    expect(buildDueDateString("2027-05", 31)).toBe("2027-05-31");
  });

  it("validates exact calendar dates including leap years", () => {
    expect(isValidDateYmd("2028-02-29")).toBe(true);
    expect(isValidDateYmd("2027-02-29")).toBe(false);
    expect(isValidDateYmd("2027-04-31")).toBe(false);
    expect(isValidDateYmd("2026-12-28")).toBe(true);
    expect(isValidDateYmd("2026-13-01")).toBe(false);
  });

  it("enforces billing start date and future cap for auto-generation", () => {
    expect(resolveEffectiveStartMonth("2026-12-28", "2026-10-01")).toBe("2026-12");
    expect(resolveEffectiveStartMonth("2026-08-01", "2026-11-15")).toBe("2026-11");

    // Room created Dec 2026, template starts Dec 2026
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-11",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2026-12-28",
      })
    ).toBe(false);
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-12",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2026-12-28",
      })
    ).toBe(true);
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2027-01",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2026-12-28",
      })
    ).toBe(true);
    // Unbounded future blocked (> currentMonth + 1)
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2027-02",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2026-12-28",
      })
    ).toBe(false);
    // Earlier manual room/template start allows generating that earlier month when requested
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-10",
        currentMonth: "2026-12",
        roomStartDate: "2026-09-01",
        templateStartDate: "2026-10-01",
      })
    ).toBe(true);
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-09",
        currentMonth: "2026-12",
        roomStartDate: "2026-09-01",
        templateStartDate: "2026-10-01",
      })
    ).toBe(false);
  });

  it("handles year transitions cleanly", () => {
    expect(shiftBillingMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftBillingMonth("2027-01", -1)).toBe("2026-12");
    expect(diffDaysYmd("2027-01-01", "2026-12-31")).toBe(1);
  });

  it("never marks a bill overdue on its due date", () => {
    expect(deriveBillCycleStatus(false, "2026-12-27", "2026-12-28")).toBe("OVERDUE");
    expect(deriveBillCycleStatus(false, "2026-12-28", "2026-12-28")).toBe("DUE_TODAY");
    expect(deriveBillCycleStatus(false, "2026-12-29", "2026-12-28")).toBe("DUE_SOON");
    expect(deriveBillCycleStatus(false, "2027-01-05", "2026-12-28")).toBe("UPCOMING");
    expect(deriveBillCycleStatus(true, "2026-11-01", "2026-12-28")).toBe("PAID");
  });

  it("allows valid past, current, and future effectiveStartDate in Create and Edit schemas while rejecting invalid dates", () => {
    const base = {
      roomId: "room-1",
      title: "Flat Rent",
      category: "RENT" as const,
      defaultAmountRupees: "30000",
      dueDay: 5,
      splitType: "EQUAL" as const,
      participantIds: ["u1"],
      autoRemind: true,
    };

    for (const date of ["2024-06-01", "2026-12-28", "2027-04-15"]) {
      expect(
        recurringBillInputSchema.safeParse({ ...base, effectiveStartDate: date }).success
      ).toBe(true);
      expect(
        updateRecurringBillSchema.safeParse({
          ...base,
          billId: "bill-1",
          effectiveStartDate: date,
        }).success
      ).toBe(true);
    }

    for (const invalid of ["2027-02-29", "2026-04-31", "2026-13-01", "bad-date"]) {
      expect(
        recurringBillInputSchema.safeParse({ ...base, effectiveStartDate: invalid }).success
      ).toBe(false);
    }
  });

  it("never auto-generates before max(roomStart, templateEffectiveStart) even when template starts in the past", () => {
    // Past template start (2025-07-01) inside room starting 2026-12-28 -> floor is 2026-12
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2025-07",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2025-07-01",
      })
    ).toBe(false);
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-11",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2025-07-01",
      })
    ).toBe(false);
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-12",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2025-07-01",
      })
    ).toBe(true);

    // Future template start (2027-01-10) inside room starting 2026-12-28 -> floor is 2027-01
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2026-12",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2027-01-10",
      })
    ).toBe(false);
    expect(
      isMonthEligibleForAutoGeneration({
        billingMonth: "2027-01",
        currentMonth: "2026-12",
        roomStartDate: "2026-12-28",
        templateStartDate: "2027-01-10",
      })
    ).toBe(true);
  });
});
