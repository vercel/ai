---
'@ai-sdk/alibaba': patch
---

fix(provider/alibaba): send inline images in video `img_url` as data URLs

Video model IDs that resolve to the legacy image-to-video request format, which carries the start image in `input.img_url`, sent an image passed as inline data (bytes or a base64 string, through `image` or a first frame) as bare base64. These are `wan2.6-i2v`, `wan2.6-i2v-flash`, and unlisted IDs containing `-i2v` whose `wan` / `wanx` version is below 3, such as `wan2.5-i2v-preview`. Alibaba's API documentation requires a URL or a `data:<media type>;base64,<data>` value in that field. The image is now sent as a data URL, as images in `input.media` already are. URL images are sent as before, and so is string data that already starts with `data:`, `http://` or `https://` (in any letter case, after optional leading whitespace).

Inline images are subject to the API's length limit on `img_url`: a request with a larger inline image was rejected at task creation with the provider's stated maximum of 131,072 characters, which leaves room for an image of about 96 KB.
