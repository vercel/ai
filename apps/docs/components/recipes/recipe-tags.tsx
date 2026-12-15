import { Badge } from './badge';

/**
 * A recipe's tags, shown at the top of its page. The content sync adds the
 * component to recipes (see scripts/sync-content-utils.mjs).
 */
export const RecipeTags = ({ tags }: { tags: string[] }) => (
  <div className="not-prose mb-6 flex flex-row flex-wrap gap-2">
    {tags.map(tag => (
      <Badge key={tag}>{tag}</Badge>
    ))}
  </div>
);
