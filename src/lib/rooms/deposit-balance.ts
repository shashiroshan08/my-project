/** Security deposits are a separate ledger and never an expense or settlement. */
export function validateDepositEntry(balancePaise:number, kind:"DEPOSIT"|"DEDUCTION"|"REFUND", amountPaise:number):string|null{
  if(!Number.isSafeInteger(balancePaise)||balancePaise<0||!Number.isSafeInteger(amountPaise)||amountPaise<=0)return "Enter a positive amount.";
  if(kind!=="DEPOSIT"&&amountPaise>balancePaise)return "Deduction or refund exceeds the deposit held.";
  if(kind==="DEPOSIT"&&balancePaise+amountPaise>100000000)return "Deposit balance exceeds the limit.";
  return null;
}
