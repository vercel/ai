import type { HarnessV2TurnSettings } from './harness-v2-turn-settings';
import type { HarnessV2UserMessage } from './harness-v2-user-message';

/**
 * User input accepted by a harness session.
 */
export type HarnessV2Submission =
  | {
      /**
       * Starts a new user turn.
       */
      readonly type: 'prompt';

      /**
       * User message delivered to the harness.
       */
      readonly message: HarnessV2UserMessage;

      /**
       * Settings that apply to this turn. When multiple queued prompts are
       * delivered together as a single turn, the adapter must use the settings
       * from the latest queued prompt among them.
       */
      readonly settings: HarnessV2TurnSettings;
    }
  | {
      /**
       * Adds direction to the currently active turn without starting a new one.
       * If the active turn finishes before any effect delivers the steering
       * message, it remains undelivered and becomes eligible to start the next
       * turn (using the previous turn's settings if no prompt is queued with
       * it).
       */
      readonly type: 'steer';

      /**
       * User message inserted into the active turn.
       */
      readonly message: HarnessV2UserMessage;
    }
  | {
      /**
       * Cancels the turn that is running when the cancel is recorded. The
       * harness stops the turn's work and finishes the turn with finish reason
       * `cancelled`, which delivers the cancel. A cancel recorded while no turn
       * is running, or whose turn finishes with another reason, is withdrawn.
       * Prompts waiting for a later turn are not affected.
       */
      readonly type: 'cancel';
    }
  | {
      /**
       * Withdraws a previously submitted prompt, steering message, or cancel
       * if it has not been delivered yet. Once withdrawn, the target
       * submission is no longer returned by `getUndeliveredSubmissions()`.
       */
      readonly type: 'withdraw';

      /**
       * ID of the submission to withdraw.
       */
      readonly submissionId: string;
    };
