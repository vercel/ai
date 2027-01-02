import { describe, expect, it } from 'vitest';
import transformer from '../codemods/v7/rename-system-to-instructions';
import { applyTransform, testTransform } from './test-utils';

describe('rename-system-to-instructions', () => {
  it('transforms correctly', () => {
    testTransform(transformer, 'rename-system-to-instructions');
  });

  it('does not modify files without ai imports', () => {
    const input = `
const keystoneField = {
  system: true,
  label: 'System Name',
};
const { system } = req.body;
console.log(db.system);
`;
    expect(applyTransform(transformer, input)).toBe(input);
  });

  it('does not modify unrelated domain objects or member expressions in files with ai imports', () => {
    const input = `import { generateText } from 'ai';

const metadata = {
  system: 'keystone-field',
  version: 1,
};

const user = {
  id: 123,
  system: 'admin',
};

const { system } = getSystemConfig();

console.log(user.system);
`;
    expect(applyTransform(transformer, input)).toBe(input);
  });

  it('transforms inline generateText options object', () => {
    const input = `import { generateText } from 'ai';

await generateText({
  model: 'gpt-4o',
  system: 'You are helpful',
  prompt: 'Hello',
});
`;
    const expected = `import { generateText } from 'ai';

await generateText({
  model: 'gpt-4o',
  instructions: 'You are helpful',
  prompt: 'Hello',
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('transforms new Agent options object', () => {
    const input = `import { Agent } from 'ai';

const agent = new Agent({
  model: 'gpt-4o',
  system: 'You are a helpful agent',
});
`;
    const expected = `import { Agent } from 'ai';

const agent = new Agent({
  model: 'gpt-4o',
  instructions: 'You are a helpful agent',
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('transforms prepareStep returned object and callback member access', () => {
    const input = `import { streamText } from 'ai';

await streamText({
  model: 'gpt-4o',
  prompt: 'Hello',
  prepareStep: () => ({
    system: 'concise',
  }),
  onStart: (event) => {
    console.log(event.system);
  },
});
`;
    const expected = `import { streamText } from 'ai';

await streamText({
  model: 'gpt-4o',
  prompt: 'Hello',
  prepareStep: () => ({
    instructions: 'concise',
  }),
  onStart: (event) => {
    console.log(event.instructions);
  },
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('recognizes legacy experimental_onStart and experimental_onStepStart callbacks', () => {
    const input = `import { generateText } from 'ai';

await generateText({
  model: 'gpt-4o',
  prompt: 'Hello',
  experimental_onStart: (event) => {
    console.log(event.system);
  },
  experimental_onStepStart: ({ system }) => {
    console.log(system);
  },
});
`;
    const expected = `import { generateText } from 'ai';

await generateText({
  model: 'gpt-4o',
  prompt: 'Hello',
  experimental_onStart: (event) => {
    console.log(event.instructions);
  },
  experimental_onStepStart: ({ instructions: system }) => {
    console.log(system);
  },
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('transforms named callback handlers declared separately', () => {
    const input = `import { generateText } from 'ai';

function handleStart(event) {
  console.log(event.system);
}

const handleStepStart = ({ system }) => {
  console.log(system);
};

await generateText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onStart: handleStart,
  experimental_onStepStart: handleStepStart,
});
`;
    const expected = `import { generateText } from 'ai';

function handleStart(event) {
  console.log(event.instructions);
}

const handleStepStart = ({ instructions: system }) => {
  console.log(system);
};

await generateText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onStart: handleStart,
  experimental_onStepStart: handleStepStart,
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('transforms destructuring system from callback event inside the body', () => {
    const input = `import { generateText } from 'ai';

await generateText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onStart: (event) => {
    const { system } = event;
    console.log(system);
  },
});
`;
    const expected = `import { generateText } from 'ai';

await generateText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onStart: (event) => {
    const { instructions: system } = event;
    console.log(system);
  },
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('rewrites local reads of renamed options objects without touching shadowed names', () => {
    const input = `import { generateText } from 'ai';

const options = {
  model: 'gpt-4o',
  system: 'You are helpful',
  prompt: 'Hello',
};

console.log(options.system);
const { system } = options;
console.log(system);

function unrelated(options) {
  console.log(options.system);
}

await generateText(options);
`;
    const expected = `import { generateText } from 'ai';

const options = {
  model: 'gpt-4o',
  instructions: 'You are helpful',
  prompt: 'Hello',
};

console.log(options.instructions);
const { instructions: system } = options;
console.log(system);

function unrelated(options) {
  console.log(options.system);
}

await generateText(options);
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('tracks options supplied through spreads including chained fragments', () => {
    const input = `import { generateText } from 'ai';

const base = {
  system: 'You are concise',
};

const fragment = {
  ...base,
};

await generateText({
  model: 'gpt-4o',
  prompt: 'Hi',
  ...fragment,
});

console.log(base.system);
`;
    const expected = `import { generateText } from 'ai';

const base = {
  instructions: 'You are concise',
};

const fragment = {
  ...base,
};

await generateText({
  model: 'gpt-4o',
  prompt: 'Hi',
  ...fragment,
});

console.log(base.instructions);
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('does not rename shadowed event references inside nested closures', () => {
    const input = `import { streamText } from 'ai';

await streamText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onStart: (event) => {
    console.log(event.system);
    items.forEach((event) => {
      console.log(event.system);
    });
  },
});
`;
    const expected = `import { streamText } from 'ai';

await streamText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onStart: (event) => {
    console.log(event.instructions);
    items.forEach((event) => {
      console.log(event.system);
    });
  },
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });

  it('does not rename unrelated object literals inside callbacks and only transforms returned objects in prepareStep', () => {
    const input = `import { streamText } from 'ai';

await streamText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onFinish: (event) => {
    console.log({ system: 'log-meta', value: event.system });
  },
  prepareStep: () => {
    const log = { system: 'audit-log' };
    console.log(log);
    return {
      system: 'step-specific',
    };
  },
});
`;
    const expected = `import { streamText } from 'ai';

await streamText({
  model: 'gpt-4o',
  prompt: 'Hello',
  onFinish: (event) => {
    console.log({ system: 'log-meta', value: event.instructions });
  },
  prepareStep: () => {
    const log = { system: 'audit-log' };
    console.log(log);
    return {
      instructions: 'step-specific',
    };
  },
});
`;
    expect(applyTransform(transformer, input)).toBe(expected);
  });
});
