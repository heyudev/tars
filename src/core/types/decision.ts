import { z } from "zod";

export const ChatRunModeSchema = z.enum(["off", "dry_run", "live"]);
export type ChatRunMode = z.infer<typeof ChatRunModeSchema>;

export const ActionLevelSchema = z.enum(["L1", "L2"]);
export type ActionLevel = z.infer<typeof ActionLevelSchema>;

export const ActionTypeSchema = z.enum([
  "reply_in_thread",
  "post_in_chat",
  "send_dm",
  "propose_meeting",
  "update_item",
]);
export type ActionType = z.infer<typeof ActionTypeSchema>;

export const DeliveryStyleSchema = z.enum(["short_reply", "streaming_card", "card"]);
export type DeliveryStyle = z.infer<typeof DeliveryStyleSchema>;

export const ProposedActionSchema = z.object({
  type: ActionTypeSchema,
  level: ActionLevelSchema,
  target: z.string().min(1),
  deliveryStyle: DeliveryStyleSchema.default("short_reply"),
  content: z.string().min(1),
  itemRef: z.string().nullable().default(null),
});
export type ProposedAction = z.infer<typeof ProposedActionSchema>;

export const ItemStateSchema = z.enum([
  "Detected",
  "NeedsOwner",
  "Open",
  "Blocked",
  "Resolved",
  "Dismissed",
  "Expired",
]);
export type ItemState = z.infer<typeof ItemStateSchema>;

export const DecisionAssessmentSchema = z.object({
  value: z.string().min(1),
  responsibility: z.string().min(1),
  contextSufficiency: z.string().min(1),
  timing: z.string().min(1),
  risk: z.string().min(1),
});

export const DecisionOutputSchema = z
  .object({
    decision: z.enum(["act", "observe", "ignore"]),
    summary: z.string().min(1),
    assessment: DecisionAssessmentSchema,
    evidence: z.array(z.string().min(1)).default([]),
    actions: z.array(ProposedActionSchema).default([]),
    revisitAfterSec: z.number().int().positive().nullable().default(null),
  })
  .superRefine((val, ctx) => {
    if (val.decision === "act" && val.actions.length === 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["actions"],
        message: 'Decision "act" must include at least one proposed action',
      });
    }
    if (val.decision !== "act" && val.actions.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["actions"],
        message: `Decision "${val.decision}" must not include actions`,
      });
    }
  });

export type DecisionOutput = z.infer<typeof DecisionOutputSchema>;

export function parseDecisionOutput(input: unknown): DecisionOutput {
  return DecisionOutputSchema.parse(input);
}
