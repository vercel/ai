import {
  createEventSourceResponseHandler as coreCreateEventSourceResponseHandler,
  createJsonErrorResponseHandler as coreCreateJsonErrorResponseHandler,
  createJsonLinesResponseHandler as coreCreateJsonLinesResponseHandler,
  createJsonResponseHandler as coreCreateJsonResponseHandler,
  parseJSON as coreParseJSON,
  parseJsonEventStream as coreParseJsonEventStream,
  parseProviderOptions as coreParseProviderOptions,
  resolveProviderOptions as coreResolveProviderOptions,
  safeParseJSON as coreSafeParseJSON,
  safeValidateTypes as coreSafeValidateTypes,
  validateTypes as coreValidateTypes,
} from '@ai-sdk/provider-utils-core';
import { adaptZodSchema } from './schema';

export const validateTypes: typeof coreValidateTypes = ({ schema, ...rest }) =>
  coreValidateTypes({ ...rest, schema: adaptZodSchema(schema) });

export const safeValidateTypes: typeof coreSafeValidateTypes = ({
  schema,
  ...rest
}) => coreSafeValidateTypes({ ...rest, schema: adaptZodSchema(schema) });

export const parseJSON: typeof coreParseJSON = (({
  text,
  schema,
}: {
  text: string;
  schema?: Parameters<typeof adaptZodSchema>[0];
}) =>
  schema == null
    ? coreParseJSON({ text })
    : coreParseJSON({
        text,
        schema: adaptZodSchema(schema),
      })) as typeof coreParseJSON;

export const safeParseJSON: typeof coreSafeParseJSON = (({
  text,
  schema,
}: {
  text: string;
  schema?: Parameters<typeof adaptZodSchema>[0];
}) =>
  schema == null
    ? coreSafeParseJSON({ text })
    : coreSafeParseJSON({
        text,
        schema: adaptZodSchema(schema),
      })) as typeof coreSafeParseJSON;

export const parseJsonEventStream: typeof coreParseJsonEventStream = ({
  schema,
  ...rest
}) => coreParseJsonEventStream({ ...rest, schema: adaptZodSchema(schema) });

export const parseProviderOptions: typeof coreParseProviderOptions = ({
  schema,
  ...rest
}) => coreParseProviderOptions({ ...rest, schema: adaptZodSchema(schema) });

export const resolveProviderOptions: typeof coreResolveProviderOptions = ({
  schema,
  ...rest
}) => coreResolveProviderOptions({ ...rest, schema: adaptZodSchema(schema) });

export const createJsonErrorResponseHandler: typeof coreCreateJsonErrorResponseHandler =
  ({ errorSchema, ...rest }) =>
    coreCreateJsonErrorResponseHandler({
      ...rest,
      errorSchema: adaptZodSchema(errorSchema),
    });

export const createEventSourceResponseHandler: typeof coreCreateEventSourceResponseHandler =
  (chunkSchema, options) =>
    coreCreateEventSourceResponseHandler(adaptZodSchema(chunkSchema), options);

export const createJsonResponseHandler: typeof coreCreateJsonResponseHandler = (
  responseSchema,
  options,
) => coreCreateJsonResponseHandler(adaptZodSchema(responseSchema), options);

export const createJsonLinesResponseHandler: typeof coreCreateJsonLinesResponseHandler =
  (responseSchema, options) =>
    coreCreateJsonLinesResponseHandler(adaptZodSchema(responseSchema), options);
