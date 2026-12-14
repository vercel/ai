export type OpenAIRealtimeModelLiveId = 'gpt-live-1' | (string & {});

export type OpenAIRealtimeContextAppendOptions = {
  channel?: 'instructions' | 'thinking' | 'commentary';
};

/** Experimental Live options under sessionConfig.providerOptions.openai. */
export type OpenAIRealtimeModelLiveOptions = {
  client?: {
    dataChannel: {
      allowedClientEvents?: 'all' | string[];
      allowedServerEvents?:
        | 'all'
        | Array<{ type: string; responseEvent?: string }>;
    };
  };
  delegation?: { type: 'client' } | null;
  input?: Array<
    | {
        type: 'message';
        role: 'developer' | 'user';
        content: [{ type: 'input_text'; text: string }];
      }
    | {
        type: 'message';
        role: 'assistant';
        content: [{ type: 'text' | 'output_text'; text: string }];
      }
  >;
  store?: boolean;
  voice?: { id: string };
};
