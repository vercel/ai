---
'@ai-sdk/alibaba': patch
---

fix(provider/alibaba): send inline images to wan2.6 image-to-video as data URLs

On wan2.6 image-to-video models (`wan2.6-i2v`, `wan2.6-i2v-flash`), an image passed as inline data (bytes or a base64 string, through `image` or a first frame) was sent in `input.img_url` as bare base64, which the API does not accept: the task failed with `Invalid URL '…'` or did not finish. It is now sent as a `data:<media type>;base64,` URL, as the API requires and as wan2.7 and wan3 models already do. URL images, and string data that is already a data URL, are sent as before.
