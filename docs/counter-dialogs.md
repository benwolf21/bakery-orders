# Canceling a payment choice at the counter

**Scope** · Web order cards in Bakery Orders. All checks used fictional orders or a recording API stub. The picker records payments in the order ledger.

## What went wrong

Selecting **Cancel** returned the translated button label instead of the explicit empty result. The payment handler treated any nonempty string as a method. With a simulated balance of 425 cents, the old client attempted to record 425 cents under the method “Cancel”. This test did not contact a payment processor.

The picker now preserves explicit values, including null and false. The order card also checks that the selected method is on its list. A dismissed prompt resolves without saving. Existing records remain unchanged.

## Repeat the checks

Run `node --test test/dialogs.test.js` to exercise the choice and payment handlers with a recording stub. To check the interface in an isolated demo, use these steps.

| Action | Expected result |
| --- | --- |
| Open a cake with several sizes from the keyboard | Focus enters the named size dialog. Tab cannot activate the order page behind it. |
| Press Escape | The dialog closes and focus returns to the cake button. |
| Open an unpaid order card’s payment picker | The cancel option receives initial focus. |
| Cancel with the button, Escape or the backdrop | No payment request. The balance stays the same. |
| Explicitly choose Cash on a fictional order | One payment request for the outstanding balance. |
| Click outside an open text prompt | The pending action finishes without saving the draft. |

## What to tell the counter team

If the balance changed when you canceled, please keep the receipt and order number. Ask the shift lead to compare the payment history with the receipt before entering another payment. Leave customer information out of the support ticket.

Si le solde a changé après avoir sélectionné « Annuler », gardez le reçu et le numéro de commande. Demandez au responsable de comparer l’historique des paiements avec le reçu avant de saisir un autre paiement. Ne joignez pas les coordonnées du client au ticket d’assistance.
