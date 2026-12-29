'use client';

import type { WeatherUIToolInvocation } from '@/lib/tools/weather-tool';
import HarnessToolView from '@/components/tool/harness-tool-view';

export default function WeatherView({
  invocation,
}: {
  invocation: WeatherUIToolInvocation;
}) {
  return (
    <HarnessToolView
      toolName="Weather"
      toolArg={invocation.input?.city}
      state={invocation.state}
      output={
        invocation.state === 'output-available'
          ? `Weather in ${invocation.output.city}: ${invocation.output.celsius}°C`
          : undefined
      }
      errorText={
        invocation.state === 'output-error' ? invocation.errorText : undefined
      }
      approval={'approval' in invocation ? invocation.approval : undefined}
    />
  );
}
