import { setComponentTemplate } from '@ember/component';
import { precompileTemplate } from '@ember/template-compilation';
import Component from '@glimmer/component';
import type { ComponentLike } from '@glint/template';
import type { AbstractChat, UIMessage } from 'ai';

/** The parts of a UI message type. */
export type PartOf<UI_MESSAGE extends UIMessage> = UI_MESSAGE['parts'][number];

/** Args every part component receives. */
export interface PartArgs<UI_MESSAGE extends UIMessage, PART> {
  /** The part, narrowed to the key it was registered under. Reactive: fields update as it streams. */
  part: PART;
  /** The message the part belongs to. */
  message: UI_MESSAGE;
  /** The index of the part in `message.parts`. */
  index: number;
  /** The chat passed to `<MessageParts @chat>`, for `addToolOutput`, `addToolApprovalResponse`, `sendMessage`. */
  chat?: AbstractChat<UI_MESSAGE>;
}

export type PartComponent<
  UI_MESSAGE extends UIMessage,
  PART = PartOf<UI_MESSAGE>,
> = ComponentLike<{
  Args: PartArgs<UI_MESSAGE, PART>;
}>;

type ToolPartOf<UI_MESSAGE extends UIMessage> = Extract<
  PartOf<UI_MESSAGE>,
  { type: `tool-${string}` }
>;
type DataPartOf<UI_MESSAGE extends UIMessage> = Extract<
  PartOf<UI_MESSAGE>,
  { type: `data-${string}` }
>;

/** The part a `PartComponents` key renders: a part type, or the `tool` / `data` / `default` fallbacks. */
export type PartForKey<
  UI_MESSAGE extends UIMessage,
  KEY extends string,
> = KEY extends 'tool'
  ? ToolPartOf<UI_MESSAGE>
  : KEY extends 'data'
    ? DataPartOf<UI_MESSAGE>
    : KEY extends 'default'
      ? PartOf<UI_MESSAGE>
      : Extract<PartOf<UI_MESSAGE>, { type: KEY }>;

/**
 * The signature of a component that renders one part type, for template-only components:
 *
 * ```gts
 * const WeatherCard: TOC<PartSignature<MyMessage, 'tool-getWeather'>> = <template>
 *   {{@part.input.city}}
 * </template>;
 * ```
 */
export interface PartSignature<
  UI_MESSAGE extends UIMessage = UIMessage,
  KEY extends PartOf<UI_MESSAGE>['type'] | 'tool' | 'data' | 'default' =
    'default',
> {
  Args: PartArgs<UI_MESSAGE, PartForKey<UI_MESSAGE, KEY>>;
}

/**
 * Components to render message parts with, keyed by part `type`:
 * `text`, `reasoning`, `file`, `source-url`, `source-document`, `step-start`, `dynamic-tool`,
 * `tool-<name>` for each tool and `data-<name>` for each data part of the message type.
 * Each component's `@part` is narrowed to that type, so tool inputs/outputs and data are typed.
 *
 * Fallback keys: `tool` (any static tool part), `data` (any data part), `default` (anything).
 */
export type PartComponents<UI_MESSAGE extends UIMessage = UIMessage> = {
  [TYPE in PartOf<UI_MESSAGE>['type']]?: PartComponent<
    UI_MESSAGE,
    Extract<PartOf<UI_MESSAGE>, { type: TYPE }>
  >;
} & {
  tool?: PartComponent<UI_MESSAGE, ToolPartOf<UI_MESSAGE>>;
  data?: PartComponent<UI_MESSAGE, DataPartOf<UI_MESSAGE>>;
  default?: PartComponent<UI_MESSAGE>;
};

export interface MessagePartsSignature<UI_MESSAGE extends UIMessage> {
  Args: {
    /** The message whose `parts` to render. */
    message: UI_MESSAGE;
    /** Components by part type (see `PartComponents`). */
    components?: PartComponents<UI_MESSAGE>;
    /** Passed to every part component as `@chat`. */
    chat?: AbstractChat<UI_MESSAGE>;
  };
  Blocks: {
    /** Renders parts that have no component. Without a block, unmatched text parts render as plain text. */
    default: [part: PartOf<UI_MESSAGE>, index: number];
  };
}

function categoryOf(type: string): 'tool' | 'data' | undefined {
  if (type.startsWith('tool-')) return 'tool';
  if (type.startsWith('data-')) return 'data';
  return undefined;
}

const isText = (part: {
  type: string;
}): part is { type: 'text'; text: string } => part.type === 'text';

/**
 * Renders `@message.parts` with the component registered for each part type (generative UI).
 *
 * ```gts
 * <MessageParts @message={{message}} @components={{parts}} @chat={{this.chat}} />
 * ```
 *
 * Parts are iterated by identity: a streamed token re-renders only the field it changes, and a
 * new part mounts one component.
 */
/**
 * Renders `@message.parts` with the component registered for each part type
 * (generative UI):
 *
 *   <MessageParts @message={{message}} @components={{parts}} @chat={{this.chat}} />
 *
 * Parts are iterated by identity: a streamed token re-renders only the field
 * it changes, and a new part mounts one component.
 */
export class MessageParts<
  UI_MESSAGE extends UIMessage = UIMessage,
> extends Component<MessagePartsSignature<UI_MESSAGE>> {
  componentFor = (
    part: PartOf<UI_MESSAGE>,
  ): PartComponent<UI_MESSAGE> | undefined => {
    const components = this.args.components as
      | Record<string, PartComponent<UI_MESSAGE> | undefined>
      | undefined;
    if (components === undefined) return undefined;
    const type = part.type;
    const category = categoryOf(type);
    return (
      components[type] ??
      (category !== undefined ? components[category] : undefined) ??
      components['default']
    );
  };

  isText = isText;
}

// Written as a precompiled template, so the package builds with tsdown like
// the other adapters; the app's template compiler compiles it.
// Whitespace control (~): no text between parts, so a parent with
// `white-space: pre-wrap` shows only the parts' own text.
setComponentTemplate(
  precompileTemplate(
    `{{~#each @message.parts as |part index|~}}
      {{~#let (this.componentFor part) as |PartComponent|~}}
        {{~#if PartComponent~}}
          <PartComponent @part={{part}} @message={{@message}} @index={{index}} @chat={{@chat}} />
        {{~else if (has-block)~}}
          {{yield part index}}
        {{~else if (this.isText part)~}}
          {{part.text}}
        {{~/if~}}
      {{~/let~}}
    {{~/each~}}`,
    { strictMode: true },
  ),
  MessageParts,
);
