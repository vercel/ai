# AI SDK - Ember integration

Ember classes for AI SDK UI, built on Ember's tracked state. The package includes `Chat`, `Completion`, and `StructuredObject` for streaming chat, text generation, and structured data.

> **Note**: requires `ember-source` 7.1 or later.

## Setup

```bash
npm i ai @ai-sdk/ember
```

## Usage

```tsx
import Component from '@glimmer/component';
import { Chat } from '@ai-sdk/ember';
import type { UIMessage } from 'ai';

type Part = UIMessage['parts'][number];

const isText = (part: Part) => part.type === 'text';

export default class ChatComponent extends Component {
  chat = new Chat(this, {});

  sayHello = () => {
    this.chat.sendMessage({ text: 'Hello!' });
  };

  <template>
    {{#each this.chat.messages key="id" as |message|}}
      {{#each message.parts key="@index" as |part|}}
        {{#if (isText part)}}
          <p>{{part.text}}</p>
        {{/if}}
      {{/each}}
    {{/each}}

    <button type="button" {{on "click" this.sayHello}}>Send</button>
  </template>
}
```

### Rendering message parts

`<MessageParts>` renders each part of a message with the component registered
for its type: `text`, `reasoning`, `file`, `source-url`, `tool-<name>`,
`data-<name>`, `dynamic-tool`, …, with `tool`, `data` and `default` as
fallbacks. `PartSignature` types `@part` from your message type, so tool inputs
and outputs and data parts are typed. Each component also gets `@message`,
`@index` and `@chat`.

```tsx
import { MessageParts, type PartSignature } from '@ai-sdk/ember';
import type { TOC } from '@ember/component/template-only';

const Weather: TOC<PartSignature<MyUIMessage, 'tool-getWeather'>> = <template>
  {{#if @part.output}}
    {{@part.input.city}}: {{@part.output.temperature}}°
  {{else}}
    Checking the weather in {{@part.input.city}}…
  {{/if}}
</template>;

const parts = { 'tool-getWeather': Weather };

<template>
  {{#each this.chat.messages key="id" as |message|}}
    <MessageParts @message={{message}} @components={{parts}} @chat={{this.chat}} />
  {{/each}}
</template>
```

Parts without a component render as plain text (`text` parts) or are yielded
to the block.

### Streaming updates

While a response streams, `chat.messages` is updated in place: a token changes
only the text of the part it belongs to, so neither the list, the message nor
its other parts render again. To render less often, pass `throttle` (ms), as in
`@ai-sdk/vue`:

```ts
chat = new Chat(this, { throttle: 50 });
```

See the [AI SDK Ember documentation](https://ai-sdk.dev/docs/getting-started/ember) for more information.
