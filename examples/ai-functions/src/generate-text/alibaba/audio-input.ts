import { alibaba } from '@ai-sdk/alibaba';
import { generateText } from 'ai';
import { run } from '../../lib/run';

run(async () => {
  const result = await generateText({
    model: alibaba('qwen3.8-omni-flash'),
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this audio about?' },
          {
            type: 'file',
            mediaType: 'audio/wav',
            data: new URL(
              'https://help-static-aliyun-doc.aliyuncs.com/file-manage-files/zh-CN/20250211/tixcef/cherry.wav',
            ),
          },
        ],
      },
    ],
  });

  console.log('Text:');
  console.log(result.text);
  console.log();

  console.log('Token usage:', result.usage);
});
