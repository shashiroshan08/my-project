import { z } from "zod";
export const RECEIPT_MAX_BYTES=180*1024;
export const RECEIPT_MAX_BASE64=Math.ceil(RECEIPT_MAX_BYTES/3)*4;
export const MAX_RECEIPT_BODY_BYTES=RECEIPT_MAX_BASE64+4096;
export const ROOM_RECEIPT_LIMIT=30;
export const GLOBAL_RECEIPT_LIMIT=250;
const identifier=z.string().trim().min(1).max(100);
const requestKey=z.string().regex(/^[A-Za-z0-9_-]{20,100}$/);
export const expenseSupportInput=z.discriminatedUnion("action",[
  z.object({action:z.literal("upload"),expectedActorUserId:identifier,jpegBase64:z.string().min(4).max(RECEIPT_MAX_BASE64),expectedReceiptVersion:z.string().max(40).nullable()}),
  z.object({action:z.literal("remove"),expectedActorUserId:identifier,expectedReceiptVersion:z.string().min(1).max(40)}),
  z.object({action:z.literal("dispute"),expectedActorUserId:identifier,requestKey,reason:z.string().trim().min(3).max(300)}),
  z.object({action:z.literal("resolve"),expectedActorUserId:identifier,disputeId:identifier,resolution:z.string().trim().min(3).max(300)}),
]);
export type ExpenseSupportInput=z.input<typeof expenseSupportInput>;
export interface ExpenseSupportDTO {
  receipt:{byteLength:number;updatedAt:string;canModify:boolean}|null;
  canUpload:boolean;
  canResolve:boolean;
  disputes:{id:string;reporterName:string;reason:string;status:"OPEN"|"RESOLVED";resolution:string|null;resolvedByName:string|null;createdAt:string;resolvedAt:string|null}[];
}
