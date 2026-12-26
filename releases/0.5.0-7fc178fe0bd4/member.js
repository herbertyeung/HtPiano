// The host owns the verified account. A hash, a saved model or a pending
// OAuth popup does not grant access.
export const canUsePianist=panel=>panel?.pianistMember===true
