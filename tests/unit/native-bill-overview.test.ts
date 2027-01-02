import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(()=>({
  session: vi.fn(), membership: vi.fn(), limit: vi.fn(), bills: vi.fn(), overview: vi.fn()
}));
vi.mock("@/lib/observability/api-timing",()=>({observeApiRoute: (_m:unknown,_p:unknown,fn:()=>unknown)=>fn()}));
vi.mock("@/lib/api/v1",()=>({
  requireApiSession:mocks.session,requireApiRoomMembership:mocks.membership,enforceApiRateLimit:mocks.limit,
  jsonOk:(body:unknown)=>Response.json(body),jsonError:(message:string,status:number)=>Response.json({message},{status}),
  parseJsonObject:vi.fn(),toActionResponse:vi.fn()
}));
vi.mock("@/lib/api/v1-core",()=>({parseOptionalBillingMonth:(month:string|null)=>month??undefined}));
vi.mock("@/lib/dal/bills",()=>({getRoomBillsDTO:mocks.bills,getRoomOpenBillCounts:mocks.overview}));
vi.mock("@/lib/security/rate-limit-core",()=>({RATE_LIMIT_POLICIES:{mobileApiRead:{},mobileApiWrite:{}}}));
vi.mock("@/features/bills/actions",()=>({createRecurringBillAction:vi.fn()}));
import {GET} from "@/app/api/v1/rooms/[roomId]/bills/route";
const context={params:Promise.resolve({roomId:"isolated-room"})};
const counts={pendingCount:2,pendingTotalPaise:70000,dueTodayCount:1,overdueCount:1,priorMonthOverdueCount:1,oldestOverdueMonth:"2026-12"};
const req=(overview=false)=>new Request("http://local.invalid/api/v1/rooms/isolated-room/bills?month=2027-01"+(overview?"&overview=1":""));
describe("native bill overview parity",()=>{
 beforeEach(()=>{vi.clearAllMocks();mocks.session.mockResolvedValue({session:{user:{id:"qa-user"}}});mocks.membership.mockResolvedValue({membership:{roomId:"isolated-room"}});mocks.limit.mockResolvedValue(null);mocks.bills.mockResolvedValue({billingMonth:"2027-01",cycles:[]});mocks.overview.mockResolvedValue(counts);});
 it("returns the existing monthly response unchanged without opting in",async()=>{const response=await GET(req(),context);expect(await response.json()).toEqual({bills:{billingMonth:"2027-01",cycles:[]}});expect(mocks.overview).not.toHaveBeenCalled();});
 it("returns the same cross-month counts used by the website only when requested",async()=>{const response=await GET(req(true),context);expect(await response.json()).toEqual({bills:{billingMonth:"2027-01",cycles:[]},openBillCounts:counts});expect(mocks.overview).toHaveBeenCalledWith("isolated-room");expect(mocks.bills.mock.invocationCallOrder[0]).toBeLessThan(mocks.overview.mock.invocationCallOrder[0]);});
 it("rejects unauthorized room access without reading bills or overview",async()=>{mocks.membership.mockResolvedValue({response:Response.json({error:"Forbidden"},{status:403})});const response=await GET(req(true),context);expect(response.status).toBe(403);expect(mocks.bills).not.toHaveBeenCalled();expect(mocks.overview).not.toHaveBeenCalled();});
 it("never calls the aggregate helper for a missing room",async()=>{mocks.bills.mockResolvedValue(null);const response=await GET(req(true),context);expect(response.status).toBe(404);expect(mocks.overview).not.toHaveBeenCalled();});
});
