import { formatINR } from "@/lib/money";
import type { SmartInsight } from "@/types/domain";

export type AssistantIntent =
  | "GREETING"
  | "THANKS"
  | "HELP"
  | "BALANCE"
  | "BILLS"
  | "CHORES"
  | "CATEGORY"
  | "BUDGET_SUMMARY"
  | "UNSUPPORTED";

export interface AssistantSuggestedLink {
  label: string;
  href: string;
}

export interface IntentContextSummary {
  roomName: string;
  memberCount: number;
  monthlyBudgetPaise: number;
  spentThisMonthPaise: number;
  previousMonthPaise: number;
  rentTotalPaise: number;
  utilitiesTotalPaise: number;
  topCategoryLabel: string | null;
  topCategoryPaise: number;
  userBalancePaise: number;
  suggestedTransfersCount: number;
  pendingSettlementsCount: number;
  pendingBillsCount: number;
  dueTodayBillsCount: number;
  overdueBillsCount: number;
  oldestOverdueBillMonth?: string | null;
  openChoresCount: number;
  overdueChoresCount: number;
}

const BALANCE_REGEX =
  /\b(balances?|owe|owes|owing|settle|settlements?|upi|transfers?|pay\s*back|who\s+owes)\b/i;
const CHORES_REGEX =
  /\b(chores?|tasks?|clean|cleaning|rotate|rotation|dut(?:y|ies)|assign(?:ed|ment)?)\b/i;
const BILLS_REGEX =
  /\b(bills?|due|overdue|rent|utilit(?:y|ies)|electricity|water|wi-?fi|gas|maintenance)\b/i;
const CATEGORY_REGEX =
  /\b(categor(?:y|ies)|top|highest|biggest|largest|unusual|spike|spikes|where\s+(?:is|did)\s+(?:our|my|the)\s+money|electric(?:ity)?|wi-?fi|grocer(?:y|ies))\b/i;
const BUDGET_SUMMARY_REGEX =
  /\b(budget|spend|spent|spending|total|monthly|month|expenses?|costs?|summary|summarize|overview|trend|trends|compare|comparison|how\s+much)\b/i;

const HELP_REGEX =
  /\b(help|what\s+can\s+you\s+do|how\s+do\s+you\s+work|commands?|examples?|features?|guide|menu)\b/i;
const GREETING_REGEX =
  /^(?:h+i+|hey+y*|h+e+l+o+|hola|namaste|yo+|sup|wassup|what'?s\s+up|good\s+(?:morning|afternoon|evening)|how\s+(?:are|r)\s+(?:you|u)(?:\s+doing)?)(?:[\s,!?.]+(?:there|assistant|roomieflow|bot|team|all|friend|bro|mate))?[\s!?.]*$/i;
const THANKS_OR_BYE_REGEX =
  /^(?:thanks?(?:\s+you|\s+a\s+lot|\s+so\s+much)?|thank\s+you(?:\s+so\s+much)?|thx|ty|ok+|okay|cool|great|awesome|nice|got\s+it|bye+|goodbye|see\s+(?:you|ya)|gn|good\s+night)[\s!?.]*$/i;

/**
 * Classifies a user prompt into an explicit intent.
 * Financial/room keywords always take precedence when combined with a greeting
 * (e.g., "Hi, what is my balance?" -> "BALANCE").
 * Unrecognized messages return "UNSUPPORTED" instead of dumping a financial summary.
 */
export function classifyAssistantIntent(rawPrompt: string): AssistantIntent {
  const q = rawPrompt.trim().replace(/\s+/g, " ");
  if (!q) return "GREETING";

  // Explicit domain intents first (handles mixed prompts like "Hi, any overdue chores?")
  if (BALANCE_REGEX.test(q)) return "BALANCE";
  if (CHORES_REGEX.test(q)) return "CHORES";
  if (BILLS_REGEX.test(q) && !/\b(summary|summarize|budget|overview|trend|compare)\b/i.test(q)) {
    return "BILLS";
  }
  if (CATEGORY_REGEX.test(q) && !/\b(budget|summary|summarize|overview|vs\s+budget)\b/i.test(q)) {
    return "CATEGORY";
  }
  if (BUDGET_SUMMARY_REGEX.test(q)) return "BUDGET_SUMMARY";

  // Conversational & help intents
  if (HELP_REGEX.test(q)) return "HELP";
  if (GREETING_REGEX.test(q)) return "GREETING";
  if (THANKS_OR_BYE_REGEX.test(q)) return "THANKS";

  return "UNSUPPORTED";
}

/**
 * Returns deterministic, read-only navigation links relevant to the classified intent.
 * Never mutates records or invents routes.
 */
export function buildAssistantSuggestedLinks(
  intent: AssistantIntent,
  oldestOverdueBillMonth?: string | null
): AssistantSuggestedLink[] {
  const billsHref = oldestOverdueBillMonth
    ? `/bills?month=${encodeURIComponent(oldestOverdueBillMonth)}`
    : "/bills";

  switch (intent) {
    case "BALANCE":
      return [
        { label: "Open Balances & Settlements", href: "/expenses/balances" },
        { label: "View Shared Expenses", href: "/expenses" },
      ];
    case "BILLS":
      return [
        { label: "Open Rent & Utilities", href: billsHref },
        { label: "View Expenses", href: "/expenses" },
      ];
    case "CHORES":
      return [{ label: "Open Household Tasks", href: "/chores" }];
    case "CATEGORY":
      return [
        { label: "Open Analytics", href: "/analytics" },
        { label: "Browse Expenses", href: "/expenses" },
      ];
    case "BUDGET_SUMMARY":
      return [
        { label: "Open Dashboard", href: "/dashboard" },
        { label: "Open Analytics", href: "/analytics" },
        { label: "Open Balances", href: "/expenses/balances" },
      ];
    case "GREETING":
    case "HELP":
      return [
        { label: "Dashboard", href: "/dashboard" },
        { label: "Balances", href: "/expenses/balances" },
        { label: "Bills", href: billsHref },
        { label: "Household Tasks", href: "/chores" },
      ];
    case "THANKS":
    case "UNSUPPORTED":
    default:
      return [];
  }
}

/**
 * Builds a deterministic, room-grounded response based on the classified intent.
 * Financial summaries and key insights are included ONLY for relevant financial/room queries.
 */
export function buildDeterministicReply(
  prompt: string,
  context: IntentContextSummary,
  insights: SmartInsight[]
): {
  intent: AssistantIntent;
  message: string;
  suggestedLinks: AssistantSuggestedLink[];
} {
  const intent = classifyAssistantIntent(prompt);
  const lines: string[] = [];

  switch (intent) {
    case "GREETING":
      return {
        intent,
        suggestedLinks: buildAssistantSuggestedLinks(
          intent,
          context.oldestOverdueBillMonth
        ),
        message:
          `Hi! I'm your RoomieFlow Assistant for ${context.roomName}.\n` +
          `I can help you check:\n` +
          `• Monthly spending vs. budget\n` +
          `• Your net balance and settlement plan\n` +
          `• Rent, utility bills, due dates, and overdue alerts\n` +
          `• Active and overdue household tasks\n\n` +
          `What would you like to check?`,
      };

    case "THANKS":
      return {
        intent,
        suggestedLinks: [],
        message: `You're welcome! Ask anytime you want an update on ${context.roomName}.`,
      };

    case "HELP":
      return {
        intent,
        suggestedLinks: buildAssistantSuggestedLinks(
          intent,
          context.oldestOverdueBillMonth
        ),
        message:
          `Here are things you can ask me about ${context.roomName}:\n` +
          `• "Summarize our monthly spending vs budget"\n` +
          `• "What is my current balance and settlement plan?"\n` +
          `• "Which category has the highest or unusual spend?"\n` +
          `• "Which bills are due today or overdue?"\n` +
          `• "Any overdue household tasks we should rotate?"`,
      };

    case "UNSUPPORTED":
      return {
        intent,
        suggestedLinks: [],
        message:
          `I can only help with ${context.roomName}'s shared-living data — spending, budgets, balances, bills, and household tasks.\n\n` +
          `Try asking something like:\n` +
          `• "How much did we spend this month?"\n` +
          `• "What is my current balance?"\n` +
          `• "Which bills are due today or overdue?"\n` +
          `• "Any overdue household tasks?"`,
      };

    case "BALANCE": {
      const statusText =
        context.userBalancePaise > 0
          ? `you are owed ${formatINR(context.userBalancePaise)}`
          : context.userBalancePaise < 0
            ? `you owe ${formatINR(Math.abs(context.userBalancePaise))}`
            : "you are completely settled up (₹0)";
      lines.push(
        `Your net balance in ${context.roomName}: ${statusText}.`,
        context.suggestedTransfersCount > 0
          ? `All room balances can be cleared in ${context.suggestedTransfersCount} simplified transfer${context.suggestedTransfersCount === 1 ? "" : "s"}.`
          : "There are currently no pending transfers needed."
      );
      if (context.pendingSettlementsCount > 0) {
        lines.push(
          `${context.pendingSettlementsCount} marked payment${context.pendingSettlementsCount === 1 ? " is" : "s are"} awaiting recipient confirmation in Balances.`
        );
      }
      break;
    }

    case "BILLS":
      lines.push(
        `Rent & Utilities status for ${context.roomName}:`,
        `• Unpaid bills this month: ${context.pendingBillsCount}`,
        `• Due today: ${context.dueTodayBillsCount}`,
        `• Overdue: ${context.overdueBillsCount}`,
        `Logged housing totals this period — Rent: ${formatINR(context.rentTotalPaise)}, Utilities: ${formatINR(context.utilitiesTotalPaise)}.`
      );
      break;

    case "CHORES":
      lines.push(
        `Household Tasks status for ${context.roomName}:`,
        `• Open scheduled tasks: ${context.openChoresCount}`,
        `• Overdue tasks: ${context.overdueChoresCount}`,
        context.overdueChoresCount > 0
          ? "Tip: Open Household Tasks to complete or reassign overdue tasks fairly."
          : "Great pace — no household tasks are currently overdue!"
      );
      break;

    case "CATEGORY": {
      lines.push(
        context.topCategoryLabel
          ? `Top spending category in ${context.roomName} is ${context.topCategoryLabel} (${formatINR(context.topCategoryPaise)}).`
          : `No expenses have been logged in ${context.roomName} yet.`,
        `Rent total: ${formatINR(context.rentTotalPaise)} · Utilities total: ${formatINR(context.utilitiesTotalPaise)}.`
      );
      const spike = insights.find((i) => i.id.startsWith("ins-spike-"));
      if (spike) {
        lines.push("", `${spike.title}: ${spike.summary}`);
      }
      break;
    }

    case "BUDGET_SUMMARY":
      lines.push(
        `Here is your live summary for ${context.roomName} (${context.memberCount} member${context.memberCount === 1 ? "" : "s"}):`,
        `• Spent this month: ${formatINR(context.spentThisMonthPaise)}${
          context.monthlyBudgetPaise > 0
            ? ` of ${formatINR(context.monthlyBudgetPaise)} (${Math.round((context.spentThisMonthPaise / context.monthlyBudgetPaise) * 100)}%)`
            : ""
        }`
      );
      if (context.previousMonthPaise > 0) {
        const diff = context.spentThisMonthPaise - context.previousMonthPaise;
        const pct = Math.round((diff / context.previousMonthPaise) * 100);
        lines.push(
          `• vs. last month: ${formatINR(context.previousMonthPaise)} (${pct >= 0 ? "+" : ""}${pct}%)`
        );
      }
      if (context.topCategoryLabel) {
        lines.push(
          `• Highest category: ${context.topCategoryLabel} (${formatINR(context.topCategoryPaise)})`
        );
      }
      lines.push(
        `• Bills: ${context.pendingBillsCount} unpaid (${context.dueTodayBillsCount} due today, ${context.overdueBillsCount} overdue)`,
        `• Household Tasks: ${context.openChoresCount} open (${context.overdueChoresCount} overdue)`,
        `• Your net balance: ${formatINR(context.userBalancePaise, { showSign: true })}`
      );
      if (insights.length > 0) {
        lines.push("", `Key insight: ${insights[0].title} — ${insights[0].summary}`);
      }
      break;
  }

  return {
    intent,
    message: lines.join("\n"),
    suggestedLinks: buildAssistantSuggestedLinks(
      intent,
      context.oldestOverdueBillMonth
    ),
  };
}
