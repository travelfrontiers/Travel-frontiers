import assert from "node:assert/strict";
import { test } from "node:test";
import { buildActions, includeNewPayments, makeMessage } from "../src/lib/crm-operations-engine.mjs";

function run(due, amount=50, seen=true, legacy=false, archived=false) {
  const today="2026-12-04";
  const actions=buildActions({today,now:today+"T08:30:00Z",
    payments:[{id:"p",trip_id:"t",due_on:due,amount_remaining:amount,currency:"EUR"}],
    trips:[{id:"t",status:"confirmed",archived_at:archived?today:null}],
    leads:[],proposals:[],tasks:[],services:[]});
  return makeMessage(includeNewPayments(actions,seen?["payment:p:"+due]:[]),today,legacy);
}

for (const [name, passed] of [
 ["véspera já avisado",run("2026-12-05").count===1 && run("2026-12-05").text.includes("Amanhã")],
 ["dois dias antes",run("2026-12-06").count===1],
 ["vencimento",run("2026-12-04").count===1],
 ["dia seguinte",run("2026-12-03").count===1],
 ["dia sem repetição",run("2026-12-07").count===0],
 ["primeira deteção",run("2026-12-07",50,false).count===1],
 ["pago",run("2026-12-05",0).count===0],
 ["arquivado",run("2026-12-05",50,true,false,true).count===0],
 ["ferrolho legado não afeta véspera", run("2026-12-05",50,true,true).count===1],
 ["sem duplicar marco legado",run("2026-12-04",50,true,true).count===0]
]) test(name, () => assert.ok(passed));
