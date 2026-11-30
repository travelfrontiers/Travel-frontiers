import {NextRequest} from "next/server";
import {additionalInsuranceSales, insuranceCommission, insurancePricing, isAdditionalInsurance} from "@/lib/crm-insurance";
import {calculateCommission, roundEuro, commissionRulesVersion, type CommissionInputs} from "@/lib/commission";
import {crmConfig, payload, failure, privateJson, rpc, rows, uuid, nullableId, dateOnly, CrmError} from "@/lib/crm-office-api";
import {lisbonDay} from "@/lib/crm-calendar";
import {paymentScheduleLabel, receiptKinds, receiptMethods, receiptParties, type FinanceDetail, type FinanceSummary,type Receipt} from "@/lib/crm-finance";

import {customerReceipt, payableCents, travelers, validQuotas, validShares} from "@/lib/crm-payment-split";
import {readSplit, writeSplit} from "@/lib/crm-payment-split-store";

export const runtime="nodejs";
const maxAmount=9999999999.99;
function money(value:unknown, minimum=0, maximum=maxAmount) {
  if ((typeof value!=="string" && typeof value!=="number") || !/^\d{1,10}(?:\.\d{1,2})?$/.test(String(value))) {
    throw new CrmError("Indica um montante válido com até duas casas decimais.");
  }
  const amount=Number(value);
  if(amount<minimum || amount>maximum) throw new CrmError("O montante está fora do intervalo permitido.");
  return amount;
}
function date(value:unknown) {
  if(!dateOnly(value)) throw new CrmError("Indica uma data válida.");
  return value;
}
function cleanText(value:unknown, maximum:number, required=false) {
  const result=typeof value==="string"?value.trim():"";
  if(result.length>maximum || (required&&!result)) throw new CrmError("Revê os campos de texto.");
  return result;
}
function commissionInputs(raw:unknown):CommissionInputs {
  if(!raw || typeof raw!=="object" || Array.isArray(raw)) throw new CrmError("Revê os dados da calculadora.");
  const input=raw as Record<string,unknown>;
  if(typeof input.travelerCount!=="number" || !Number.isInteger(input.travelerCount) || input.travelerCount<1 || input.travelerCount>50 ||
     typeof input.selfTravels!=="boolean" || typeof input.shareSaving!=="boolean" || typeof input.cedeCommission!=="boolean") {
    throw new CrmError("Indica um número de viajantes entre 1 e 50 e revê as opções.");
  }
  return {
    ...(input.bookingGross == null ? {} : {bookingGross:money(input.bookingGross)}),
    commission:money(input.commission,0,1e8),travelerCount:input.travelerCount,travelerPrice:money(input.travelerPrice,0,1e8),
    selfTravels:input.selfTravels,shareSaving:input.shareSaving,
    cedeCommission:input.cedeCommission,requestedCession:money(input.requestedCession,0,1e8),
  };
}
type InsuranceSale = Parameters<typeof additionalInsuranceSales>[0][number] & { trip_id: string; id: string; title: string };

async function loadInsuranceSales(config: Awaited<ReturnType<typeof crmConfig>>, tripId?: string) {
  const params = new URLSearchParams({
    select: "id,title,trip_id,service_type,details,finance_source,service_status,sale_price,net_cost,service_commission,service_adjustment,finance_currency,finance_basis,finance_quantity",
    service_type: "eq.insurance", service_status: "neq.cancelled", sale_price: "not.is.null", order: "id",
  });
  if (tripId) params.set("trip_id", "eq." + tripId);
  return rows<InsuranceSale>(config, "crm_trip_services", params);
}

function includeInsurance(summary: FinanceSummary, sales: readonly InsuranceSale[]) {
  const insuranceSales = (additionalInsuranceSales(sales).get(summary.currency.toUpperCase()) ?? 0) / 100;
  const additional_commissions = sales.filter(s => isAdditionalInsurance(s) && s.service_commission != null && s.finance_currency).map(s => {
    const quantity = s.finance_basis === "person" ? s.finance_quantity ?? 1 : 1;
    const amount = Math.round(insuranceCommission(s) * 100) * quantity / 100;
    return { id: s.id, label: s.title || "Seguro", currency: s.finance_currency!.toUpperCase(), amount,
      received: s.service_status === "completed" ? amount : 0 };
  });
  if (!insuranceSales || summary.total_amount == null) return { ...summary, additional_commissions };
  const eligible = sales.filter(s => isAdditionalInsurance(s) && s.service_status !== "cancelled" && s.sale_price != null && s.finance_currency?.toUpperCase() === summary.currency.toUpperCase());
  const agency = eligible.every(s => s.net_cost != null) ? eligible.reduce((total, s) => {
    const cents = s.service_status === "completed" && s.service_commission != null
      ? Math.round(s.sale_price! * 100) - Math.round(s.service_commission * 100)
      : insurancePricing(Math.round(s.net_cost! * 100), 0).gupi;
    return total + cents * (s.finance_basis === "person" ? s.finance_quantity ?? 1 : 1);
  }, 0) / 100 : null;
  return {
    ...summary,
    additional_commissions,
    insurance_agency: agency,
    insurance_sales: insuranceSales,
    payable_total: roundEuro((summary.payable_total ?? summary.total_amount) + insuranceSales),
    balance: summary.balance == null ? null : roundEuro(summary.balance + insuranceSales),
    unscheduled_amount: summary.unscheduled_amount == null ? null : roundEuro(summary.unscheduled_amount + insuranceSales),
  };
}

// Keep the payer and receipt in the same version-checked database write.
const payerHeader = /^\[tf-payer-v1:([a-f0-9-]{36}|guest-\d+|plain)\](?:\n|$)/;
function decodeReceipt(receipt: Receipt): Receipt {
  const match = receipt.notes?.match(payerHeader);
  if (!match) return receipt;
  return {...receipt,payer_id:match[1] === "plain" ? null : match[1],notes:receipt.notes!.slice(match[0].length) || null};
}
async function loadDetail(config: Awaited<ReturnType<typeof crmConfig>>, tripId: string) {
  const [detail, sales] = await Promise.all([
    rpc<FinanceDetail|null>(config,"crm_finance_reconciled_detail",{p_trip_id:tripId}), loadInsuranceSales(config,tripId),
  ]);
  if (!detail) throw new CrmError("A viagem já não existe.",404);
  return {...detail, schedule:detail.schedule.map(item=>({...item,label:paymentScheduleLabel(item.label)})), receipts:detail.receipts.map(decodeReceipt), summary:includeInsurance(detail.summary,sales)};
}

export async function GET(request:NextRequest) {
  try {
    const config=await crmConfig(request);
    const tripId=request.nextUrl.searchParams.get("trip_id");
    if(tripId) {
      if(!uuid(tripId)) throw new CrmError("Viagem inválida.");
      const detail = await loadDetail(config, tripId);
      const ids = travelers(detail).filter(uuid);
      const clients = ids.length ? await rows<{id:string;full_name:string}>(config,"crm_clients",new URLSearchParams({select:"id,full_name",id:"in.("+ids.join(",")+")"})) : [];
      const names = Object.fromEntries(clients.map(c=>[c.id,c.full_name]));
      if (request.nextUrl.searchParams.get("split") === "1") {
        const settings = await readSplit(config,tripId,detail.summary.currency);
        return privateJson({settings,names,detail});
      }
      return privateJson({...detail,traveler_names:names});
    }
    const params=new URLSearchParams({select:"*",order:"next_due_on.asc.nullslast,trip_id"});
    if(request.nextUrl.searchParams.get("alerts")==="true") {
      params.set("status","neq.cancelled");
      params.set("archived_at","is.null");
      params.set("or","(overdue_amount.gt.0,due_soon_amount.gt.0)");
    }
    const [trips, sales] = await Promise.all([
      rows<FinanceSummary>(config,"crm_commission_overview",params),
      loadInsuranceSales(config),
    ]);
    const salesByTrip = new Map<string, InsuranceSale[]>();
    for (const sale of sales) {
      const tripSales = salesByTrip.get(sale.trip_id) ?? [];
      tripSales.push(sale);
      salesByTrip.set(sale.trip_id, tripSales);
    }
    return privateJson({trips: trips.map(trip => includeInsurance(trip, salesByTrip.get(trip.trip_id) ?? []))});
  } catch(cause) { return failure(cause); }
}

export async function POST(request:NextRequest) {
  try {
    const config=await crmConfig(request);
    const body=await payload(request);
    if(!uuid(body.trip_id) || typeof body.expected_version!=="number" ||
       !Number.isInteger(body.expected_version) || body.expected_version<0 || body.expected_version>2147483647) {
      throw new CrmError("Viagem ou versão inválida.");
    }
    if(!nullableId(body.id)) throw new CrmError("Registo inválido.");
    const id=body.id||null;
    let data:Record<string,unknown>;
    switch(body.action) {
      case "split_quotas":
      case "split_receipt": {
        const detail = await loadDetail(config, body.trip_id);
        const settings = await readSplit(config,body.trip_id,detail.summary.currency);
        if (detail.summary.version !== body.expected_version || settings.revision !== body.revision)
          throw new CrmError("Os pagamentos ou a divisão mudaram. Atualiza antes de guardar.",409);
        const ids = travelers(detail);
        const shares = body.shares;
        if (body.action === "split_quotas") {
          if (shares !== null && !validQuotas(shares,ids,payableCents(detail))) throw new CrmError("A soma das quotas tem de corresponder ao total a cobrar.");
          settings.quotas = shares;
        } else {
          const receipt = detail.receipts.find(r=>r.id === id && customerReceipt(r));
          if (!receipt) throw new CrmError("Seleciona um pagamento ou reembolso do cliente.");
          if (shares === null) settings.receipts[receipt.id] = {kind:receipt.kind,shares:{}};
          else {
            if (!validShares(shares,ids,Math.round(receipt.amount*100))) throw new CrmError("Distribui o valor integral do movimento pelos viajantes.");
            settings.receipts[receipt.id] = {kind:receipt.kind,shares:Object.fromEntries(Object.entries(shares).filter(([,v])=>v>0))};
          }
        }
        settings.revision++;
        await writeSplit(config,body.trip_id,settings);
        return privateJson({settings});
      }
      case "commission_manual_save":
      case "commission_manual_clear": {
        data=body.action==="commission_manual_save"
          ? {amount:money(body.amount),notes:cleanText(body.notes,2000,true)} : {};
        await rpc(config,"crm_set_manual_commission",{p_trip_id:body.trip_id,p_version:body.expected_version,
          p_amount:body.action==="commission_manual_save"?data.amount:null,
          p_notes:body.action==="commission_manual_save"?data.notes:null});
        return privateJson({ok:true});
      }
      case "discount_save":
      case "discount_reverse": {
        if(body.action==="discount_reverse") {
          if(!uuid(id)) throw new CrmError("Seleciona o desconto a anular.");
          data={id};
        } else {
          if(!["participant","customer"].includes(String(body.kind)) ||
            typeof body.charge_commission!=="boolean" || typeof body.included_in_total!=="boolean" ||
            (body.charge_commission && body.kind!=="customer") ||
            !nullableId(body.source_schedule_id) || !nullableId(body.source_receipt_id)) {
            throw new CrmError("Revê o tipo, o efeito do desconto e os registos a reclassificar.");
          }
          data={kind:body.kind,amount:money(body.amount,0.01),charge_commission:body.charge_commission,
            included_in_total:body.included_in_total,notes:cleanText(body.notes,2000),
            source_schedule_id:body.source_schedule_id || null,source_receipt_id:body.source_receipt_id || null};
        }
        await rpc(config,"crm_mutate_trip_discount",{p_trip_id:body.trip_id,p_version:body.expected_version,p_action:body.action,p_data:data});
        return privateJson({ok:true});
      }
      case "total_save":
        data={amount:money(body.amount)};
        break;
      case "schedule_save":
        data={id,label:cleanText(body.label,160,true),amount:money(body.amount,0.01),due_on:date(body.due_on)};
        break;
      case "build_plan":
        data={deposit_amount:money(body.deposit_amount),
          deposit_due_on:body.deposit_due_on?date(body.deposit_due_on):null,
          balance_due_on:body.balance_due_on?date(body.balance_due_on):null};
        break;
      case "receipt_save": {
        if(typeof body.kind!=="string" || !Object.hasOwn(receiptKinds,body.kind) ||
           typeof body.method!=="string" || !Object.hasOwn(receiptMethods,body.method) ||
           typeof body.received_by!=="string" || !Object.hasOwn(receiptParties,body.received_by) || !nullableId(body.document_id)) {
          throw new CrmError("Revê o tipo, a confirmação e o comprovativo do movimento.");
        }
        if(date(body.paid_on)>lisbonDay(new Date().toISOString())) throw new CrmError("A data do movimento não pode estar no futuro.");
        data={id,kind:body.kind,amount:money(body.amount,0.01),paid_on:body.paid_on,method:body.method,
          received_by:body.received_by,document_id:body.document_id||null,reference:cleanText(body.reference,160),notes:cleanText(body.notes,2000,body.kind==="commission_refund")};
        let payer = typeof body.payer_id === "string" ? body.payer_id : "";
        if (payer || id) {
          const detail = await loadDetail(config,body.trip_id);
          if (payer && (id || !travelers(detail).includes(payer) || !["customer_payment","customer_refund"].includes(body.kind)))
            throw new CrmError("Seleciona um viajante desta reserva.");
          if (id) payer = detail.receipts.find(r=>r.id===id)?.payer_id ?? "";
        }
        const notes = String(data.notes ?? "");
        if (payer || payerHeader.test(notes)) {
          const prefix = "[tf-payer-v1:" + (payer || "plain") + "]";
          const stored = notes ? prefix + "\n" + notes : prefix;
          if (stored.length > 2000) throw new CrmError("Encurta as notas para guardar o pagamento com o viajante.");
          data.notes = stored;
        }
        break;
      }
      case "schedule_delete":
      case "receipt_delete":
        if(!uuid(id)) throw new CrmError("Seleciona o registo a remover.");
        data={id};
        break;
      case "commission_save": {
        const inputs=commissionInputs(body.inputs);
        const result=calculateCommission(inputs);
        data={snapshot:{inputs,result,rules_version:commissionRulesVersion},apply_to_total:body.apply_to_total===true};
        break;
      }
      case "commission_confirm":
      case "commission_settle": {
        const settled=body.action==="commission_settle";
        if(!nullableId(body.document_id)||settled&&!uuid(body.document_id)) throw new CrmError("Seleciona o comprovativo da viagem.");
        const effectiveOn=date(body.effective_on);
        if(effectiveOn>lisbonDay(new Date().toISOString())) throw new CrmError("A data não pode estar no futuro.");
        data={amount:settled?null:money(body.amount),effective_on:effectiveOn,reference:cleanText(body.reference,160,true),
          notes:cleanText(body.notes,2000,settled),document_id:body.document_id||null};
        await rpc(config,"crm_review_commission",{p_trip_id:body.trip_id,p_version:body.expected_version,p_action:body.action,p_data:data});
        return privateJson({ok:true});
      }
      case "commission_clear":
        data={};
        break;
      default:
        throw new CrmError("Ação inválida.");
    }
    await rpc(config,"crm_finance_mutate",{p_trip_id:body.trip_id,p_expected_version:body.expected_version,p_action:body.action,p_data:data});
    return privateJson({ok:true});
  } catch(cause) { return failure(cause); }
}
