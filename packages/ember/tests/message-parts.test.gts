import Component from '@glimmer/component';
import type { TOC } from '@ember/component/template-only';
import type Owner from '@ember/owner';
import {
  DefaultChatTransport,
  type UIMessage,
  type UIMessageChunk,
} from 'ai';
import { describe, expect, test } from 'vitest';
import {
  Chat,
  MessageParts,
  type PartArgs,
  type PartComponents,
  type PartSignature,
} from '../src/index';
import {
  createControlledStream,
  createFetch,
  render,
  uiMessageStreamResponse,
} from './helpers';

type WeatherMessage = UIMessage<
  never,
  { weather: { city: string; temperature: number } },
  {
    getWeather: {
      input: { city: string };
      output: { temperature: number };
    };
  }
>;

const TextPart: TOC<PartSignature<WeatherMessage, 'text'>> = <template>
  <p class="text">{{@part.text}}</p>
</template>;

const ReasoningPart: TOC<PartSignature<WeatherMessage, 'reasoning'>> =
  <template><p class="reasoning">{{@part.text}}</p></template>;

const WeatherTool: TOC<PartSignature<WeatherMessage, 'tool-getWeather'>> =
  <template>
    <div class="weather-tool" data-state={{@part.state}}>
      {{@part.input.city}}
      {{#if @part.output}}
        <span class="temperature">{{@part.output.temperature}}</span>
      {{/if}}
    </div>
  </template>;

const WeatherData: TOC<PartSignature<WeatherMessage, 'data-weather'>> =
  <template>
    <div class="weather-data">{{@part.data.city}}: {{@part.data.temperature}}</div>
  </template>;

const AnyTool: TOC<PartSignature<WeatherMessage, 'tool'>> = <template>
  <div class="any-tool">{{@part.type}}</div>
</template>;

const AnyData: TOC<PartSignature<WeatherMessage, 'data'>> = <template>
  <div class="any-data">{{@part.type}}</div>
</template>;

const Fallback: TOC<PartSignature<WeatherMessage>> = <template>
  <div class="fallback">{{@part.type}} #{{@index}}</div>
</template>;

const message = (parts: WeatherMessage['parts']): WeatherMessage => ({
  id: 'm1',
  role: 'assistant',
  parts,
});

const text = (element: Element, selector: string) =>
  element.querySelector(selector)?.textContent?.trim();

describe('MessageParts', () => {
  test('renders text parts as plain text without components', async () => {
    const m = message([
      { type: 'text', text: 'Hello' },
      { type: 'text', text: ' world' },
    ]);
    const { screen } = render(
      <template><div class="out"><MessageParts @message={{m}} /></div></template>,
    );

    // no whitespace between parts
    await expect
      .poll(() => screen.element().querySelector('.out')?.textContent)
      .toBe('Hello world');
  });

  test('renders each part with the component registered for its type', async () => {
    const components: PartComponents<WeatherMessage> = {
      text: TextPart,
      reasoning: ReasoningPart,
      'tool-getWeather': WeatherTool,
      'data-weather': WeatherData,
    };
    const m = message([
      { type: 'reasoning', text: 'thinking' },
      {
        type: 'tool-getWeather',
        toolCallId: 't1',
        state: 'output-available',
        input: { city: 'Berlin' },
        output: { temperature: 21 },
      },
      { type: 'data-weather', data: { city: 'Paris', temperature: 18 } },
      { type: 'text', text: 'Done' },
    ]);
    const { screen } = render(
      <template>
        <MessageParts @message={{m}} @components={{components}} />
      </template>,
    );
    const element = screen.element();

    await expect.poll(() => text(element, '.text')).toBe('Done');
    expect(text(element, '.reasoning')).toBe('thinking');
    expect(
      element.querySelector('.weather-tool')?.getAttribute('data-state'),
    ).toBe('output-available');
    expect(text(element, '.weather-tool .temperature')).toBe('21');
    expect(text(element, '.weather-data')).toBe('Paris: 18');
  });

  test('falls back to the tool, data and default components', async () => {
    const components: PartComponents<WeatherMessage> = {
      tool: AnyTool,
      data: AnyData,
      default: Fallback,
    };
    const m = message([
      {
        type: 'tool-getWeather',
        toolCallId: 't1',
        state: 'input-available',
        input: { city: 'Rome' },
      },
      { type: 'data-weather', data: { city: 'Rome', temperature: 30 } },
      { type: 'step-start' },
    ]);
    const { screen } = render(
      <template>
        <MessageParts @message={{m}} @components={{components}} />
      </template>,
    );
    const element = screen.element();

    await expect.poll(() => text(element, '.any-tool')).toBe('tool-getWeather');
    expect(text(element, '.any-data')).toBe('data-weather');
    expect(text(element, '.fallback')).toBe('step-start #2');
  });

  test('yields parts without a component to the block', async () => {
    const components: PartComponents<WeatherMessage> = { text: TextPart };
    const m = message([
      { type: 'text', text: 'Hi' },
      {
        type: 'source-url',
        sourceId: 's1',
        url: 'https://example.com',
        title: 'Example',
      },
    ]);
    const { screen } = render(
      <template>
        <MessageParts @message={{m}} @components={{components}} as |part index|>
          <span class="unmatched">{{part.type}}@{{index}}</span>
        </MessageParts>
      </template>,
    );
    const element = screen.element();

    await expect.poll(() => text(element, '.text')).toBe('Hi');
    expect(text(element, '.unmatched')).toBe('source-url@1');
  });

  test('passes @chat, @message and @index to part components', async () => {
    let received: PartArgs<UIMessage, unknown> | undefined;
    class Spy extends Component<{ Args: PartArgs<UIMessage, unknown> }> {
      constructor(owner: Owner, args: PartArgs<UIMessage, unknown>) {
        super(owner, args);
        received = args;
      }
      <template>spy</template>
    }
    const chat = new Chat();
    const m: UIMessage = {
      id: 'x',
      role: 'assistant',
      parts: [{ type: 'text', text: 'a' }],
    };
    const components: PartComponents = { text: Spy };
    render(
      <template>
        <MessageParts @message={{m}} @components={{components}} @chat={{chat}} />
      </template>,
    );

    await expect.poll(() => received).toBeDefined();
    expect(received?.chat).toBe(chat);
    expect(received?.message).toBe(m);
    expect(received?.index).toBe(0);
  });

  test('streams into part components and mounts each part component once', async () => {
    let mounted = 0;
    class CountingText extends Component<{
      Args: PartArgs<UIMessage, { type: 'text'; text: string }>;
    }> {
      constructor(
        owner: Owner,
        args: PartArgs<UIMessage, { type: 'text'; text: string }>,
      ) {
        super(owner, args);
        mounted++;
      }
      <template><p class="streamed">{{@part.text}}</p></template>
    }
    const components: PartComponents = {
      text: CountingText,
      reasoning: ReasoningPart as never,
    };
    const { stream, write, close } = createControlledStream<UIMessageChunk>();
    const { fetch } = createFetch(() => uiMessageStreamResponse(stream));
    const chat = new Chat({
      transport: new DefaultChatTransport<UIMessage>({ api: '/api/chat', fetch }),
    });

    const { screen } = render(
      <template>
        {{#each chat.messages key="id" as |m|}}
          <div class="message {{m.role}}">
            <MessageParts @message={{m}} @components={{components}} />
          </div>
        {{/each}}
      </template>,
    );
    const element = screen.element();

    const sending = chat.sendMessage({ text: 'hi' });
    write({ type: 'start', messageId: 'a1' });
    write({ type: 'reasoning-start', id: 'r' });
    write({ type: 'reasoning-delta', id: 'r', delta: 'hmm' });
    write({ type: 'reasoning-end', id: 'r' });
    write({ type: 'text-start', id: '0' });
    for (const delta of ['Hello', ',', ' world']) {
      write({ type: 'text-delta', id: '0', delta });
    }
    await expect
      .poll(() => text(element, '.assistant .streamed'))
      .toBe('Hello, world');
    write({ type: 'text-end', id: '0' });
    write({ type: 'finish' });
    close();
    await sending;

    expect(text(element, '.assistant .reasoning')).toBe('hmm');
    // one for the user message, one for the assistant text part
    expect(mounted).toBe(2);
  });
});
