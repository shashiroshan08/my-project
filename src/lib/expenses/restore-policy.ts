export const EXPENSE_UNDO_WINDOW_MS=15*60_000;
/** Reversal is only for a recently soft-deleted ordinary expense, not a payment. */
export function canRestoreExpense(input:{deletedAt:Date|null;now:Date;linkedBill:boolean;membershipIntact:boolean;settlementChanged:boolean;authorized:boolean}):{ok:true}|{ok:false;message:string}{
  if(!input.authorized)return {ok:false,message:"Only the person who deleted this expense or a room admin can undo it."};
  if(!input.deletedAt||input.now.getTime()-input.deletedAt.getTime()<0||input.now.getTime()-input.deletedAt.getTime()>EXPENSE_UNDO_WINDOW_MS)return {ok:false,message:"The 15-minute undo window has ended."};
  if(input.linkedBill)return {ok:false,message:"A linked paid bill cannot be restored through expense undo."};
  if(!input.membershipIntact)return {ok:false,message:"Room membership changed. Review your balances instead of restoring this expense."};
  if(input.settlementChanged)return {ok:false,message:"A settlement changed after this expense was deleted. Review balances before making a correction."};
  return {ok:true};
}
