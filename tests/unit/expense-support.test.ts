import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
import sharp from "sharp";
import {normalizeReceiptPhoto} from "@/lib/expenses/receipt-photo";
import {expenseSupportInput,RECEIPT_MAX_BYTES,GLOBAL_RECEIPT_LIMIT,ROOM_RECEIPT_LIMIT} from "@/lib/expenses/support-contract";
describe("private receipt and expense concern",()=>{
  it("validates and removes metadata from an actual JPEG",async()=>{
    const source=await sharp({create:{width:600,height:100,channels:3,background:"#e5e7eb"}}).withMetadata({orientation:1}).jpeg().toBuffer();
    const normalized=await normalizeReceiptPhoto(source.toString("base64"));
    expect(normalized.byteLength).toBeLessThanOrEqual(RECEIPT_MAX_BYTES);
    const meta=await sharp(Buffer.from(normalized.jpegBase64,"base64")).metadata();
    expect(meta.format).toBe("jpeg");
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
  });
  it("rejects fake, mismatched, truncated and oversized photo content",async()=>{
    await expect(normalizeReceiptPhoto("not a receipt")).rejects.toThrow();
    await expect(normalizeReceiptPhoto(Buffer.from([255,216,255,1,2,3,255,217]).toString("base64"))).rejects.toThrow();
    const png=await sharp({create:{width:10,height:10,channels:3,background:"#000000"}}).png().toBuffer();
    await expect(normalizeReceiptPhoto(png.toString("base64"))).rejects.toThrow();
    await expect(normalizeReceiptPhoto(Buffer.alloc(RECEIPT_MAX_BYTES+1).toString("base64"))).rejects.toThrow();
    expect(ROOM_RECEIPT_LIMIT).toBeLessThan(GLOBAL_RECEIPT_LIMIT);
  });
  it("validates stable request key, actor and bounded reason",()=>{
    expect(expenseSupportInput.safeParse({action:"dispute",expectedActorUserId:"a",requestKey:"q".repeat(36),reason:"Incorrect amount"}).success).toBe(true);
    expect(expenseSupportInput.safeParse({action:"dispute",expectedActorUserId:"a",requestKey:"short",reason:"bad"}).success).toBe(false);
    expect(expenseSupportInput.safeParse({action:"dispute",expectedActorUserId:"a",requestKey:"q".repeat(36),reason:"a".repeat(301)}).success).toBe(false);
  });
  it("does not expose image content without scoped membership or change expenses and settlements",()=>{
    const dal=readFileSync("src/lib/dal/expense-support.ts","utf8");
    expect(dal).toContain("roomieflow-receipt-quota");
    expect(dal).toContain('existing.updatedAt.toISOString()!==input.expectedReceiptVersion');
    expect(dal).toContain("eq(schema.roomMembers.userId,actorId)");
    expect(dal).toContain("isNull(schema.expenses.deletedAt)");
    expect(dal).not.toMatch(/tx\.(update|insert|delete)\(schema\.(expenses|expenseSplits|settlements)\)/);
    const route=readFileSync("src/app/api/v1/expenses/[expenseId]/support/route.ts","utf8");
    expect(route).toContain("MAX_RECEIPT_BODY_BYTES");
    expect(route).toContain("requireApiRoomMembership(");
    expect(route).toContain("input.data.expectedActorUserId!==auth.session.user.id");
  });
  it("migration creates only new receipt and dispute tables",()=>{
    const s=readFileSync("drizzle/0012_expense_proof_and_disputes.sql","utf8");
    expect(s.match(/CREATE TABLE /g)).toHaveLength(2);
    expect(s).not.toMatch(/(^|\n)\s*(DROP|TRUNCATE|DELETE FROM|UPDATE)\b/i);
  });
});
