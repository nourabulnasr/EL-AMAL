import { customerSettings,quotationSettings } from "./customer-readiness";
import { customerHandlers } from "./customer-http";
import { allowRequest, requestLimitKey } from "./request-limits";
import { loadFreshCatalogue } from "./load-catalogue";
import { deliveryEventsEnabled } from "./delivery-wake";
import { refreshDeliveryHealth, wakeDeliveryAfterCommit } from "./delivery-runtime";
import {
  submitCustomerEnquiry,
  resendCustomerEnquiry,
} from "./customer-service";
async function cms() {
  const [{ getPayload }, { default: config }] = await Promise.all([
    import("payload"),
    import("@/payload.config"),
  ]);
  return getPayload({ config });
}
function settings() {
  const value = customerSettings();
  if (!value) throw new Error("Customer intake unavailable");
  return value;
}
export const handlers = customerHandlers({
  settings: customerSettings,
  quotationEnabled:()=>!!quotationSettings(),
  allow: async (headers, scope) =>
    allowRequest(await cms(), requestLimitKey(headers, scope), 6),
  submit: (input) =>
    wakeDeliveryAfterCommit(
      async()=>submitCustomerEnquiry(
        await cms(),input,await loadFreshCatalogue(),settings(),
        deliveryEventsEnabled(process.env)?refreshDeliveryHealth:undefined,
      ),
      result=>!result.repeated,
    ),
  resend: async (reference) => {
    await wakeDeliveryAfterCommit(
      async()=>resendCustomerEnquiry(await cms(),reference,settings()),
      result=>result?.outcome==='queued',
    );
  },
});
