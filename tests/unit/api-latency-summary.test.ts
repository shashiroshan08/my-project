import { describe, expect, it } from "vitest";
import {parseEvent,summarize} from "../../scripts/api-latency.mjs";
describe("private latency report", () => {
  const base={event:"roomieflow.api",method:"GET",route:"/api/v1/profile",status:200};
  it("calculates nearest-rank p95 with explicit sample counts",()=>{
    const entries=Array.from({length:20},(_,i)=>parseEvent(JSON.stringify({...base,durationMs:i+1})));
    expect(summarize(entries)).toEqual([{route:"GET /api/v1/profile",samples:20,p95Ms:19,maxMs:20,serverErrors:0}]);
  });
  it("accepts nested Vercel messages, ignores unrelated or malformed lines",()=>{
    expect(parseEvent(JSON.stringify({message:JSON.stringify({...base,status:503,durationMs:45})}))).toEqual({method:"GET",route:"/api/v1/profile",status:503,durationMs:45});
    expect(parseEvent(JSON.stringify({...base,durationMs:5,route:"/api/v1/profile?private=1"}))).toBe(null);
    expect(parseEvent("unrelated")).toBe(null);
  });
});
