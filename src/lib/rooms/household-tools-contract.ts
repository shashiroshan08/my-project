import { z } from "zod";
export type DepositKind = "DEPOSIT" | "DEDUCTION" | "REFUND";
export type GroceryStatus = "OPEN" | "PURCHASED" | "CONVERTED" | "REMOVED";
export interface HouseholdToolsDTO {
  deposits: {id:string; memberUserId:string|null; memberName:string; balancePaise:number}[];
  depositHistory: {id:string; accountId:string; memberName:string; kind:DepositKind; amountPaise:number; note:string; createdAt:string}[];
  groceries: {id:string; title:string; quantity:string; status:GroceryStatus; convertedExpenseId:string|null}[];
  meter: {id:string; readingDate:string; previousMilli:number; currentMilli:number; tariffPaise:number; fixedPaise:number; totalPaise:number}[];
}
const identifier=z.string().min(1).max(100);
const requestKey=z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);
const value=z.string().trim().min(1).max(30);
export const householdToolInput=z.discriminatedUnion("action",[
  z.object({action:z.literal("deposit"),requestKey,memberId:identifier.optional(),accountId:identifier.optional(),kind:z.enum(["DEPOSIT","DEDUCTION","REFUND"]),amount:value,note:z.string().trim().min(2).max(180)}),
  z.object({action:z.literal("grocery-add"),requestKey,title:z.string().trim().min(2).max(100),quantity:z.string().trim().max(60)}),
  z.object({action:z.literal("grocery-status"),id:identifier,status:z.enum(["OPEN","PURCHASED","REMOVED"])}),
  z.object({action:z.literal("meter"),requestKey,date:z.string().regex(/^20\d{2}-\d{2}-\d{2}$/),previous:value,current:value,rate:value,fixed:z.string().trim().max(30)}),
]);
export type HouseholdToolInput=z.input<typeof householdToolInput>;
