---
'@ai-sdk/alibaba': patch
---

fix(provider/alibaba): send inline images to wan2.6 image-to-video as data URLs

On image-to-video models that take the start image in `input.img_url` (`wan2.6-i2v`, `wan2.6-i2v-flash`, and other image-to-video model IDs resolved to the same request format), an image passed as inline data (bytes or a base64 string, through `image` or a first frame) was sent as bare base64, which the API does not accept: the task failed with `Invalid URL '…'` or did not finish. It is now sent as a `data:<media type>;base64,` URL, as the API requires and as images in `input.media` (wan3, wan2.7 reference-to-video) already are. URL images, and string data that is already a data URL, are sent as before.
