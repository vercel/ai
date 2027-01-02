# @ai-sdk/react

## 3.0.360

### Patch Changes

- Updated dependencies [2750ffb]
  - ai@6.0.357

## 3.0.359

### Patch Changes

- ai@6.0.356

## 3.0.358

### Patch Changes

- Updated dependencies [73e67bb]
  - ai@6.0.355

## 3.0.357

### Patch Changes

- ai@6.0.354

## 3.0.356

### Patch Changes

- ai@6.0.353

## 3.0.355

### Patch Changes

- ai@6.0.352

## 3.0.354

### Patch Changes

- ai@6.0.351

## 3.0.353

### Patch Changes

- ai@6.0.350

## 3.0.352

### Patch Changes

- ai@6.0.349

## 3.0.351

### Patch Changes

- ai@6.0.348

## 3.0.350

### Patch Changes

- ai@6.0.347

## 3.0.349

### Patch Changes

- ai@6.0.346

## 3.0.348

### Patch Changes

- ai@6.0.345

## 3.0.347

### Patch Changes

- ai@6.0.344

## 3.0.346

### Patch Changes

- ai@6.0.343

## 3.0.345

### Patch Changes

- ai@6.0.342

## 3.0.344

### Patch Changes

- ai@6.0.341

## 3.0.343

### Patch Changes

- 380f2e1: fix(react): abort chats when their `useChat` id changes during a stream

  The hook now stops the chat it created when that chat is replaced (for example
  after an `id` change) or when the hook unmounts, which aborts its in-flight
  request. Pass a `chat` instance to keep a stream alive across unmounts.

  - ai@6.0.340

## 3.0.342

### Patch Changes

- ai@6.0.339

## 3.0.341

### Patch Changes

- Updated dependencies [9e7f32b]
  - @ai-sdk/provider-utils@4.0.69
  - ai@6.0.338

## 3.0.340

### Patch Changes

- Updated dependencies [ca77a27]
  - @ai-sdk/provider-utils@4.0.68
  - ai@6.0.337

## 3.0.339

### Patch Changes

- ai@6.0.336

## 3.0.338

### Patch Changes

- Updated dependencies [a6d5850]
  - ai@6.0.335

## 3.0.337

### Patch Changes

- ai@6.0.334

## 3.0.336

### Patch Changes

- Updated dependencies [2771b61]
- Updated dependencies [d59eee0]
  - ai@6.0.333
  - @ai-sdk/provider-utils@4.0.67

## 3.0.335

### Patch Changes

- ai@6.0.332

## 3.0.334

### Patch Changes

- Updated dependencies [60dc26c]
- Updated dependencies [9e8f918]
  - ai@6.0.331

## 3.0.333

### Patch Changes

- Updated dependencies [1b19ee5]
  - ai@6.0.330

## 3.0.332

### Patch Changes

- ai@6.0.329

## 3.0.331

### Patch Changes

- Updated dependencies [6b9a53a]
- Updated dependencies [88bb257]
  - ai@6.0.328
  - @ai-sdk/provider-utils@4.0.66

## 3.0.330

### Patch Changes

- ai@6.0.327

## 3.0.329

### Patch Changes

- ai@6.0.326

## 3.0.328

### Patch Changes

- Updated dependencies [4ac871e]
- Updated dependencies [f0dee4b]
  - ai@6.0.325
  - @ai-sdk/provider-utils@4.0.65

## 3.0.327

### Patch Changes

- Updated dependencies [ba3743f]
  - ai@6.0.324

## 3.0.326

### Patch Changes

- ai@6.0.323

## 3.0.325

### Patch Changes

- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
- Updated dependencies [d900e58]
  - ai@6.0.322
  - @ai-sdk/provider-utils@4.0.64

## 3.0.324

### Patch Changes

- ai@6.0.321

## 3.0.323

### Patch Changes

- ai@6.0.320

## 3.0.322

### Patch Changes

- ai@6.0.319

## 3.0.321

### Patch Changes

- Updated dependencies [28252da]
  - @ai-sdk/provider-utils@4.0.63
  - ai@6.0.318

## 3.0.320

### Patch Changes

- ai@6.0.317

## 3.0.319

### Patch Changes

- ai@6.0.316

## 3.0.318

### Patch Changes

- ai@6.0.315

## 3.0.317

### Patch Changes

- Updated dependencies [6572f26]
  - ai@6.0.314

## 3.0.316

### Patch Changes

- Updated dependencies [52803fb]
- Updated dependencies [a0f7494]
- Updated dependencies [a48e8a9]
  - ai@6.0.313

## 3.0.315

### Patch Changes

- Updated dependencies [1183cc4]
- Updated dependencies [d726591]
  - @ai-sdk/provider-utils@4.0.62
  - ai@6.0.312

## 3.0.314

### Patch Changes

- Updated dependencies [af9972b]
  - ai@6.0.311

## 3.0.313

### Patch Changes

- ai@6.0.310

## 3.0.312

### Patch Changes

- Updated dependencies [5aa3086]
  - @ai-sdk/provider-utils@4.0.61
  - ai@6.0.309

## 3.0.311

### Patch Changes

- Updated dependencies [739e9f6]
  - ai@6.0.308
  - @ai-sdk/provider-utils@4.0.60

## 3.0.310

### Patch Changes

- Updated dependencies [d5e7d82]
  - @ai-sdk/provider-utils@4.0.59
  - ai@6.0.307

## 3.0.309

### Patch Changes

- ai@6.0.306

## 3.0.308

### Patch Changes

- Updated dependencies [604b4d3]
  - @ai-sdk/provider-utils@4.0.58
  - ai@6.0.305

## 3.0.307

### Patch Changes

- fade070: fix: resume interrupted chat streams when the page becomes visible again

  `useChat` with `resume: true` no longer starts a second resume request on mount when the chat is already submitted or streaming, e.g. when remounting with a shared `Chat` instance mid-stream.

- Updated dependencies [fade070]
- Updated dependencies [8e74de0]
- Updated dependencies [a5c9cca]
- Updated dependencies [7888841]
- Updated dependencies [e466fb0]
  - ai@6.0.304

## 3.0.306

### Patch Changes

- 4a8aa9d: fix(react): prevent stale useObject streams from overwriting newer results
- Updated dependencies [c0350be]
- Updated dependencies [88aa201]
- Updated dependencies [8444abe]
  - ai@6.0.303

## 3.0.305

### Patch Changes

- Updated dependencies [5430af1]
- Updated dependencies [f8d8324]
- Updated dependencies [5df41a7]
- Updated dependencies [6a12ead]
  - ai@6.0.302

## 3.0.304

### Patch Changes

- ai@6.0.301

## 3.0.303

### Patch Changes

- ai@6.0.300

## 3.0.302

### Patch Changes

- ai@6.0.299

## 3.0.301

### Patch Changes

- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
- Updated dependencies [a9cea74]
  - ai@6.0.298
  - @ai-sdk/provider-utils@4.0.57

## 3.0.300

### Patch Changes

- Updated dependencies [8349396]
- Updated dependencies [ab0b94b]
- Updated dependencies [ce660b0]
- Updated dependencies [850d4d5]
- Updated dependencies [cdc5b56]
- Updated dependencies [d4203d2]
  - ai@6.0.297

## 3.0.299

### Patch Changes

- Updated dependencies [0741da8]
- Updated dependencies [a63fa9b]
- Updated dependencies [a61bea9]
  - ai@6.0.296

## 3.0.298

### Patch Changes

- Updated dependencies [0b38b6b]
  - ai@6.0.295

## 3.0.297

### Patch Changes

- Updated dependencies [16a04d7]
- Updated dependencies [29dc427]
  - ai@6.0.294
  - @ai-sdk/provider-utils@4.0.56

## 3.0.296

### Patch Changes

- Updated dependencies [3983fea]
  - ai@6.0.293
  - @ai-sdk/provider-utils@4.0.55

## 3.0.295

### Patch Changes

- ai@6.0.292

## 3.0.294

### Patch Changes

- ai@6.0.291

## 3.0.293

### Patch Changes

- da8b37a: fix(react): preserve active useObject cancellation state during overlapping requests
- Updated dependencies [069a945]
- Updated dependencies [7f42b4d]
- Updated dependencies [d1a36d2]
- Updated dependencies [f7f36d2]
- Updated dependencies [7c41f5e]
  - ai@6.0.290
  - @ai-sdk/provider-utils@4.0.54

## 3.0.292

### Patch Changes

- Updated dependencies [86f0089]
- Updated dependencies [da2e17b]
- Updated dependencies [f211ce5]
- Updated dependencies [2f1488e]
  - ai@6.0.289
  - @ai-sdk/provider-utils@4.0.53

## 3.0.291

### Patch Changes

- ai@6.0.288

## 3.0.290

### Patch Changes

- Updated dependencies [9af6cfa]
- Updated dependencies [82e18b0]
  - ai@6.0.287
  - @ai-sdk/provider-utils@4.0.52

## 3.0.289

### Patch Changes

- Updated dependencies [8a9722e]
- Updated dependencies [6a0f2d9]
- Updated dependencies [db02971]
- Updated dependencies [4d91999]
- Updated dependencies [b2ad994]
- Updated dependencies [9c85bd4]
- Updated dependencies [becaa32]
  - ai@6.0.286

## 3.0.288

### Patch Changes

- ai@6.0.285

## 3.0.287

### Patch Changes

- Updated dependencies [124aa53]
- Updated dependencies [0f48555]
  - ai@6.0.284

## 3.0.286

### Patch Changes

- ai@6.0.283

## 3.0.285

### Patch Changes

- ai@6.0.282

## 3.0.284

### Patch Changes

- ai@6.0.281

## 3.0.283

### Patch Changes

- Updated dependencies [04783ca]
- Updated dependencies [1a4dbb1]
  - ai@6.0.280
  - @ai-sdk/provider-utils@4.0.51

## 3.0.282

### Patch Changes

- Updated dependencies [6517262]
  - ai@6.0.279

## 3.0.281

### Patch Changes

- ai@6.0.278

## 3.0.280

### Patch Changes

- ai@6.0.277

## 3.0.279

### Patch Changes

- Updated dependencies [760ac87]
- Updated dependencies [5e43974]
  - ai@6.0.276

## 3.0.278

### Patch Changes

- ai@6.0.275

## 3.0.277

### Patch Changes

- Updated dependencies [0b790f3]
  - ai@6.0.274

## 3.0.276

### Patch Changes

- Updated dependencies [6e632b8]
  - ai@6.0.273

## 3.0.275

### Patch Changes

- Updated dependencies [e822a1d]
- Updated dependencies [8c51a25]
- Updated dependencies [cc23556]
  - ai@6.0.272
  - @ai-sdk/provider-utils@4.0.50

## 3.0.274

### Patch Changes

- Updated dependencies [9310140]
- Updated dependencies [b503790]
  - ai@6.0.271

## 3.0.273

### Patch Changes

- Updated dependencies [8bc01a1]
- Updated dependencies [fa01949]
  - ai@6.0.270

## 3.0.272

### Patch Changes

- Updated dependencies [9a521b9]
  - @ai-sdk/provider-utils@4.0.49
  - ai@6.0.269

## 3.0.271

### Patch Changes

- ai@6.0.268

## 3.0.270

### Patch Changes

- Updated dependencies [cd29175]
- Updated dependencies [e88c835]
  - ai@6.0.267

## 3.0.269

### Patch Changes

- Updated dependencies [a1bafb1]
- Updated dependencies [5642849]
- Updated dependencies [3cb50fc]
  - ai@6.0.266
  - @ai-sdk/provider-utils@4.0.48

## 3.0.268

### Patch Changes

- Updated dependencies [2d172fb]
  - @ai-sdk/provider-utils@4.0.47
  - ai@6.0.265

## 3.0.267

### Patch Changes

- Updated dependencies [6a7e701]
  - ai@6.0.264

## 3.0.266

### Patch Changes

- ai@6.0.263

## 3.0.265

### Patch Changes

- Updated dependencies [30526e9]
  - ai@6.0.262

## 3.0.264

### Patch Changes

- Updated dependencies [f1afbf9]
  - ai@6.0.261

## 3.0.263

### Patch Changes

- Updated dependencies [98c656f]
- Updated dependencies [b253d52]
- Updated dependencies [9e15cb4]
  - ai@6.0.260

## 3.0.262

### Patch Changes

- ai@6.0.259

## 3.0.261

### Patch Changes

- ai@6.0.258

## 3.0.260

### Patch Changes

- ai@6.0.257

## 3.0.259

### Patch Changes

- Updated dependencies [31205a4]
  - @ai-sdk/provider-utils@4.0.46
  - ai@6.0.256

## 3.0.258

### Patch Changes

- Updated dependencies [35a94b0]
- Updated dependencies [93d24c6]
- Updated dependencies [1bd1caf]
  - ai@6.0.255

## 3.0.257

### Patch Changes

- b519617: Preserve the generated `useObject` value when the API URL changes.
  - ai@6.0.254

## 3.0.256

### Patch Changes

- d3d3124: Avoid repeatedly deep-cloning accumulated message payloads during chat streaming.

## 3.0.255

### Patch Changes

- Updated dependencies [d91d30b]
  - ai@6.0.253

## 3.0.254

### Patch Changes

- Updated dependencies [2f96d3f]
- Updated dependencies [afb1965]
  - ai@6.0.252

## 3.0.253

### Patch Changes

- fb9a415: Reset the useCompletion input after submitting a prompt.
- Updated dependencies [d13c2e9]
  - ai@6.0.251

## 3.0.252

### Patch Changes

- Updated dependencies [a077695]
- Updated dependencies [7ce3b8c]
- Updated dependencies [b2a4d5a]
  - ai@6.0.250
  - @ai-sdk/provider-utils@4.0.45

## 3.0.251

### Patch Changes

- Updated dependencies [a774b7b]
  - ai@6.0.249

## 3.0.250

### Patch Changes

- Updated dependencies [2171d15]
  - ai@6.0.248
  - @ai-sdk/provider-utils@4.0.44

## 3.0.249

### Patch Changes

- Updated dependencies [dab0a08]
  - @ai-sdk/provider-utils@4.0.43
  - ai@6.0.247

## 3.0.248

### Patch Changes

- 987cab1: Fix `useChat` throttling so unrelated React renders cannot publish message snapshots ahead of the configured throttle cadence.
- Updated dependencies [ee2bf30]
  - @ai-sdk/provider-utils@4.0.42
  - ai@6.0.246

## 3.0.247

### Patch Changes

- Updated dependencies [0de0715]
  - ai@6.0.245

## 3.0.246

### Patch Changes

- Updated dependencies [79e58aa]
  - ai@6.0.244

## 3.0.245

### Patch Changes

- Updated dependencies [dd5d344]
  - ai@6.0.243

## 3.0.244

### Patch Changes

- ai@6.0.242

## 3.0.243

### Patch Changes

- ai@6.0.241

## 3.0.242

### Patch Changes

- ai@6.0.240

## 3.0.241

### Patch Changes

- ai@6.0.239

## 3.0.240

### Patch Changes

- Updated dependencies [9ecdefe]
- Updated dependencies [26d10c0]
- Updated dependencies [7767170]
  - @ai-sdk/provider-utils@4.0.41
  - ai@6.0.238

## 3.0.239

### Patch Changes

- Updated dependencies [f6020d7]
  - ai@6.0.237

## 3.0.238

### Patch Changes

- ai@6.0.236

## 3.0.237

### Patch Changes

- ai@6.0.235

## 3.0.236

### Patch Changes

- Updated dependencies [1efdef8]
- Updated dependencies [49414cf]
  - ai@6.0.234

## 3.0.235

### Patch Changes

- Updated dependencies [fe410e7]
- Updated dependencies [af7188c]
  - ai@6.0.233

## 3.0.234

### Patch Changes

- Updated dependencies [7644a61]
  - ai@6.0.232

## 3.0.233

### Patch Changes

- Updated dependencies [926f5a0]
- Updated dependencies [4c5a22f]
- Updated dependencies [842a383]
  - ai@6.0.231

## 3.0.232

### Patch Changes

- Updated dependencies [19093fd]
  - ai@6.0.230
  - @ai-sdk/provider-utils@4.0.40

## 3.0.231

### Patch Changes

- ai@6.0.229

## 3.0.230

### Patch Changes

- ai@6.0.228

## 3.0.229

### Patch Changes

- Updated dependencies [6ace546]
  - ai@6.0.227

## 3.0.228

### Patch Changes

- Updated dependencies [94219a2]
- Updated dependencies [b1be847]
- Updated dependencies [06fb54c]
  - ai@6.0.226
  - @ai-sdk/provider-utils@4.0.39

## 3.0.227

### Patch Changes

- ai@6.0.225

## 3.0.226

### Patch Changes

- ai@6.0.224

## 3.0.225

### Patch Changes

- ai@6.0.223

## 3.0.224

### Patch Changes

- Updated dependencies [e1af05f]
  - ai@6.0.222
  - @ai-sdk/provider-utils@4.0.38

## 3.0.223

### Patch Changes

- 1a0240b: fix(react): use the latest transport in useChat instead of a stale one
- e4e65d9: Treat nullish `useChat` IDs the same as omitted IDs so the chat instance is not recreated on every render.
- Updated dependencies [2958540]
- Updated dependencies [aa2dbe6]
- Updated dependencies [faaef7c]
- Updated dependencies [d559de9]
- Updated dependencies [45a9cbf]
- Updated dependencies [2706461]
- Updated dependencies [327642b]
- Updated dependencies [89df298]
- Updated dependencies [8ed1f83]
  - ai@6.0.221
  - @ai-sdk/provider-utils@4.0.37

## 3.0.222

### Patch Changes

- Updated dependencies [158d027]
- Updated dependencies [eb3cdd9]
- Updated dependencies [0952964]
  - ai@6.0.220
  - @ai-sdk/provider-utils@4.0.36

## 3.0.221

### Patch Changes

- ai@6.0.219

## 3.0.220

### Patch Changes

- Updated dependencies [ea1e95b]
  - ai@6.0.218
  - @ai-sdk/provider-utils@4.0.35

## 3.0.219

### Patch Changes

- Updated dependencies [fa850e6]
  - ai@6.0.217
  - @ai-sdk/provider-utils@4.0.34

## 3.0.218

### Patch Changes

- ai@6.0.216

## 3.0.217

### Patch Changes

- Updated dependencies [f66ac32]
  - ai@6.0.215

## 3.0.216

### Patch Changes

- Updated dependencies [b30e43a]
  - @ai-sdk/provider-utils@4.0.33
  - ai@6.0.214

## 3.0.215

### Patch Changes

- Updated dependencies [f19334d]
  - ai@6.0.213
  - @ai-sdk/provider-utils@4.0.32

## 3.0.214

### Patch Changes

- ai@6.0.212

## 3.0.213

### Patch Changes

- ai@6.0.211

## 3.0.212

### Patch Changes

- 1b40ac7: Publish all packages under the `@ai-v6` dist tag.
- Updated dependencies [1b40ac7]
  - ai@6.0.210
  - @ai-sdk/provider-utils@4.0.31

## 3.0.211

### Patch Changes

- Updated dependencies [d102dff]
  - ai@6.0.209

## 3.0.210

### Patch Changes

- Updated dependencies [8261640]
- Updated dependencies [f994df3]
  - ai@6.0.208

## 3.0.209

### Patch Changes

- Updated dependencies [779f5cd]
  - @ai-sdk/provider-utils@4.0.30
  - ai@6.0.207

## 3.0.208

### Patch Changes

- ai@6.0.206

## 3.0.207

### Patch Changes

- ai@6.0.205

## 3.0.206

### Patch Changes

- ai@6.0.204

## 3.0.205

### Patch Changes

- Updated dependencies [bfa5864]
- Updated dependencies [f42aa79]
- Updated dependencies [5291f7e]
- Updated dependencies [b4b575a]
  - @ai-sdk/provider-utils@4.0.29
  - ai@6.0.203

## 3.0.204

### Patch Changes

- Updated dependencies [942f2f8]
  - ai@6.0.202
  - @ai-sdk/provider-utils@4.0.28

## 3.0.203

### Patch Changes

- Updated dependencies [0c8c0ed]
  - ai@6.0.201

## 3.0.202

### Patch Changes

- Updated dependencies [14098e7]
- Updated dependencies [2cabe9c]
  - ai@6.0.200

## 3.0.201

### Patch Changes

- Updated dependencies [49d9364]
  - ai@6.0.199

## 3.0.200

### Patch Changes

- ai@6.0.198

## 3.0.199

### Patch Changes

- ai@6.0.197

## 3.0.198

### Patch Changes

- ai@6.0.196

## 3.0.197

### Patch Changes

- ai@6.0.195

## 3.0.196

### Patch Changes

- ai@6.0.194

## 3.0.195

### Patch Changes

- Updated dependencies [af580ea]
  - ai@6.0.193

## 3.0.194

### Patch Changes

- ai@6.0.192

## 3.0.193

### Patch Changes

- ai@6.0.191

## 3.0.192

### Patch Changes

- ai@6.0.190

## 3.0.191

### Patch Changes

- Updated dependencies [356c3cf]
  - ai@6.0.189

## 3.0.190

### Patch Changes

- Updated dependencies [c98715a]
  - ai@6.0.188

## 3.0.189

### Patch Changes

- ai@6.0.187

## 3.0.188

### Patch Changes

- ai@6.0.186

## 3.0.187

### Patch Changes

- ai@6.0.185

## 3.0.186

### Patch Changes

- Updated dependencies [40fc5e4]
  - ai@6.0.184

## 3.0.185

### Patch Changes

- ai@6.0.183

## 3.0.184

### Patch Changes

- Updated dependencies [e76a29a]
  - ai@6.0.182

## 3.0.183

### Patch Changes

- Updated dependencies [538974a]
  - ai@6.0.181

## 3.0.182

### Patch Changes

- Updated dependencies [253bd5a]
- Updated dependencies [57ec10f]
  - ai@6.0.180

## 3.0.181

### Patch Changes

- ai@6.0.179

## 3.0.180

### Patch Changes

- Updated dependencies [ac6f27e]
  - ai@6.0.178

## 3.0.179

### Patch Changes

- ai@6.0.177

## 3.0.178

### Patch Changes

- Updated dependencies [f591416]
  - @ai-sdk/provider-utils@4.0.27
  - ai@6.0.176

## 3.0.177

### Patch Changes

- ai@6.0.175

## 3.0.176

### Patch Changes

- ai@6.0.174

## 3.0.175

### Patch Changes

- Updated dependencies [7beadf0]
  - @ai-sdk/provider-utils@4.0.26
  - ai@6.0.173

## 3.0.174

### Patch Changes

- ai@6.0.172

## 3.0.173

### Patch Changes

- a727da4: chore: ensure consistent import handling and avoid import duplicates or cycles
- Updated dependencies [48f842a]
- Updated dependencies [a727da4]
- Updated dependencies [5fee301]
  - ai@6.0.171
  - @ai-sdk/provider-utils@4.0.25

## 3.0.172

### Patch Changes

- Updated dependencies [19d587a]
  - ai@6.0.170

## 3.0.171

### Patch Changes

- a7f3c72: trigger release for all packages after provenance setup
- Updated dependencies [2662bb5]
- Updated dependencies [a7f3c72]
  - ai@6.0.169
  - @ai-sdk/provider-utils@4.0.24

## 3.0.170

### Patch Changes

- ai@6.0.168

## 3.0.169

### Patch Changes

- ai@6.0.167

## 3.0.168

### Patch Changes

- Updated dependencies [b8d28f4]
  - ai@6.0.166

## 3.0.167

### Patch Changes

- ai@6.0.165

## 3.0.166

### Patch Changes

- ai@6.0.164

## 3.0.165

### Patch Changes

- ai@6.0.163

## 3.0.164

### Patch Changes

- ai@6.0.162

## 3.0.163

### Patch Changes

- ai@6.0.161

## 3.0.162

### Patch Changes

- ai@6.0.160

## 3.0.161

### Patch Changes

- ai@6.0.159

## 3.0.160

### Patch Changes

- Updated dependencies [295beba]
  - ai@6.0.158

## 3.0.159

### Patch Changes

- Updated dependencies [ff11aee]
  - ai@6.0.157

## 3.0.158

### Patch Changes

- ai@6.0.156

## 3.0.157

### Patch Changes

- Updated dependencies [06764c5]
  - ai@6.0.155

## 3.0.156

### Patch Changes

- ai@6.0.154

## 3.0.155

### Patch Changes

- Updated dependencies [f152133]
  - ai@6.0.153

## 3.0.154

### Patch Changes

- Updated dependencies [d42076d]
  - ai@6.0.152

## 3.0.153

### Patch Changes

- ai@6.0.151

## 3.0.152

### Patch Changes

- Updated dependencies [1003609]
  - ai@6.0.150

## 3.0.151

### Patch Changes

- ai@6.0.149

## 3.0.150

### Patch Changes

- ai@6.0.148

## 3.0.149

### Patch Changes

- Updated dependencies [6247886]
  - @ai-sdk/provider-utils@4.0.23
  - ai@6.0.147

## 3.0.148

### Patch Changes

- ai@6.0.146

## 3.0.147

### Patch Changes

- ai@6.0.145

## 3.0.146

### Patch Changes

- Updated dependencies [0469aed]
  - @ai-sdk/provider-utils@4.0.22
  - ai@6.0.144

## 3.0.145

### Patch Changes

- ai@6.0.143

## 3.0.144

### Patch Changes

- Updated dependencies [6f75953]
  - ai@6.0.142

## 3.0.143

### Patch Changes

- ai@6.0.141

## 3.0.142

### Patch Changes

- ai@6.0.140

## 3.0.141

### Patch Changes

- ai@6.0.139

## 3.0.140

### Patch Changes

- ai@6.0.138

## 3.0.139

### Patch Changes

- ai@6.0.137

## 3.0.138

### Patch Changes

- ai@6.0.136

## 3.0.137

### Patch Changes

- Updated dependencies [df6a330]
  - ai@6.0.135

## 3.0.136

### Patch Changes

- Updated dependencies [ed6876b]
  - ai@6.0.134

## 3.0.135

### Patch Changes

- 055cd68: fix: publish v6 to latest npm dist tag
- Updated dependencies [055cd68]
  - @ai-sdk/provider-utils@4.0.21
  - ai@6.0.133

## 3.0.134

### Patch Changes

- Updated dependencies [28fd5a5]
  - ai@6.0.132

## 3.0.133

### Patch Changes

- Updated dependencies [14f25f9]
  - ai@6.0.131

## 3.0.132

### Patch Changes

- ai@6.0.130

## 3.0.131

### Patch Changes

- ai@6.0.129

## 3.0.130

### Patch Changes

- ai@6.0.128

## 3.0.129

### Patch Changes

- ai@6.0.127

## 3.0.128

### Patch Changes

- Updated dependencies [578615a]
  - ai@6.0.126

## 3.0.127

### Patch Changes

- ai@6.0.125

## 3.0.126

### Patch Changes

- ai@6.0.124

## 3.0.125

### Patch Changes

- Updated dependencies [ffe0f90]
  - ai@6.0.123

## 3.0.124

### Patch Changes

- ai@6.0.122

## 3.0.123

### Patch Changes

- ai@6.0.121

## 3.0.122

### Patch Changes

- Updated dependencies [78c0e26]
  - ai@6.0.120

## 3.0.121

### Patch Changes

- Updated dependencies [ab286f1]
- Updated dependencies [d68b122]
  - ai@6.0.119

## 3.0.120

### Patch Changes

- Updated dependencies [64ac0fd]
  - @ai-sdk/provider-utils@4.0.20
  - ai@6.0.118

## 3.0.119

### Patch Changes

- Updated dependencies [d23121f]
  - ai@6.0.117

## 3.0.118

### Patch Changes

- Updated dependencies [ad4cfc2]
  - @ai-sdk/provider-utils@4.0.19
  - ai@6.0.116

## 3.0.117

### Patch Changes

- Updated dependencies [824b295]
  - @ai-sdk/provider-utils@4.0.18
  - ai@6.0.115

## 3.0.116

### Patch Changes

- Updated dependencies [2291047]
  - ai@6.0.114

## 3.0.115

### Patch Changes

- Updated dependencies [70d3980]
  - ai@6.0.113

## 3.0.114

### Patch Changes

- ai@6.0.112

## 3.0.113

### Patch Changes

- Updated dependencies [2129c82]
  - ai@6.0.111

## 3.0.112

### Patch Changes

- ai@6.0.110

## 3.0.111

### Patch Changes

- ai@6.0.109

## 3.0.110

### Patch Changes

- Updated dependencies [2a4f512]
  - ai@6.0.108

## 3.0.109

### Patch Changes

- Updated dependencies [08336f1]
  - @ai-sdk/provider-utils@4.0.17
  - ai@6.0.107

## 3.0.108

### Patch Changes

- ai@6.0.106

## 3.0.107

### Patch Changes

- Updated dependencies [58bc42d]
  - @ai-sdk/provider-utils@4.0.16
  - ai@6.0.105

## 3.0.106

### Patch Changes

- ai@6.0.104

## 3.0.105

### Patch Changes

- ai@6.0.103

## 3.0.104

### Patch Changes

- ai@6.0.102

## 3.0.103

### Patch Changes

- Updated dependencies [5230482]
  - ai@6.0.101

## 3.0.102

### Patch Changes

- Updated dependencies [b7fba77]
  - ai@6.0.100

## 3.0.101

### Patch Changes

- ai@6.0.99

## 3.0.100

### Patch Changes

- ai@6.0.98

## 3.0.99

### Patch Changes

- Updated dependencies [ebfdad1]
  - ai@6.0.97

## 3.0.98

### Patch Changes

- Updated dependencies [30c9de6]
  - ai@6.0.96

## 3.0.97

### Patch Changes

- ai@6.0.95

## 3.0.96

### Patch Changes

- ai@6.0.94

## 3.0.95

### Patch Changes

- Updated dependencies [d3769ec]
  - ai@6.0.93

## 3.0.94

### Patch Changes

- ai@6.0.92

## 3.0.93

### Patch Changes

- ai@6.0.91

## 3.0.92

### Patch Changes

- Updated dependencies [98e83ab]
  - ai@6.0.90

## 3.0.91

### Patch Changes

- ai@6.0.89

## 3.0.90

### Patch Changes

- ai@6.0.88

## 3.0.89

### Patch Changes

- ai@6.0.87

## 3.0.88

### Patch Changes

- ai@6.0.86

## 3.0.87

### Patch Changes

- ai@6.0.85

## 3.0.86

### Patch Changes

- Updated dependencies [4024a3a]
  - ai@6.0.84
  - @ai-sdk/provider-utils@4.0.15

## 3.0.85

### Patch Changes

- ai@6.0.83

## 3.0.84

### Patch Changes

- ai@6.0.82

## 3.0.83

### Patch Changes

- Updated dependencies [ee4beee]
  - ai@6.0.81

## 3.0.82

### Patch Changes

- ai@6.0.80

## 3.0.81

### Patch Changes

- ai@6.0.79

## 3.0.80

### Patch Changes

- Updated dependencies [59fcf30]
  - ai@6.0.78

## 3.0.79

### Patch Changes

- ai@6.0.77

## 3.0.78

### Patch Changes

- ai@6.0.76

## 3.0.77

### Patch Changes

- Updated dependencies [7168375]
  - ai@6.0.75
  - @ai-sdk/provider-utils@4.0.14

## 3.0.76

### Patch Changes

- Updated dependencies [471009b]
  - ai@6.0.74

## 3.0.75

### Patch Changes

- ai@6.0.73

## 3.0.74

### Patch Changes

- ai@6.0.72

## 3.0.73

### Patch Changes

- ai@6.0.71

## 3.0.72

### Patch Changes

- ai@6.0.70

## 3.0.71

### Patch Changes

- Updated dependencies [d659305]
  - ai@6.0.69

## 3.0.70

### Patch Changes

- Updated dependencies [8bf2660]
  - ai@6.0.68

## 3.0.69

### Patch Changes

- Updated dependencies [53f6731]
  - ai@6.0.67
  - @ai-sdk/provider-utils@4.0.13

## 3.0.68

### Patch Changes

- Updated dependencies [96936e5]
  - @ai-sdk/provider-utils@4.0.12
  - ai@6.0.66

## 3.0.67

### Patch Changes

- ai@6.0.65

## 3.0.66

### Patch Changes

- Updated dependencies [ce9daa3]
  - ai@6.0.64

## 3.0.65

### Patch Changes

- Updated dependencies [be95579]
  - ai@6.0.63

## 3.0.64

### Patch Changes

- Updated dependencies [2810850]
  - @ai-sdk/provider-utils@4.0.11
  - ai@6.0.62

## 3.0.63

### Patch Changes

- ai@6.0.61

## 3.0.62

### Patch Changes

- Updated dependencies [5fc42fa]
  - ai@6.0.60

## 3.0.61

### Patch Changes

- ai@6.0.59

## 3.0.60

### Patch Changes

- ai@6.0.58

## 3.0.59

### Patch Changes

- Updated dependencies [65865d8]
  - ai@6.0.57

## 3.0.58

### Patch Changes

- ai@6.0.56

## 3.0.57

### Patch Changes

- Updated dependencies [43a74df]
  - ai@6.0.55

## 3.0.56

### Patch Changes

- Updated dependencies [2f8ac87]
  - ai@6.0.54

## 3.0.55

### Patch Changes

- Updated dependencies [7ee3f10]
  - ai@6.0.53

## 3.0.54

### Patch Changes

- Updated dependencies [462ad00]
  - @ai-sdk/provider-utils@4.0.10
  - ai@6.0.52

## 3.0.53

### Patch Changes

- Updated dependencies [ea0feb5]
  - ai@6.0.51

## 3.0.52

### Patch Changes

- ai@6.0.50

## 3.0.51

### Patch Changes

- Updated dependencies [ded661b]
  - ai@6.0.49

## 3.0.50

### Patch Changes

- 4de5a1d: chore: excluded tests from src folder in npm package
- Updated dependencies [4de5a1d]
  - ai@6.0.48
  - @ai-sdk/provider-utils@4.0.9

## 3.0.49

### Patch Changes

- ai@6.0.47

## 3.0.48

### Patch Changes

- 8dc54db: chore: add src folders to package bundle
  - ai@6.0.46

## 3.0.47

### Patch Changes

- ai@6.0.45

## 3.0.46

### Patch Changes

- ai@6.0.44

## 3.0.45

### Patch Changes

- Updated dependencies [2dc9bfa]
  - ai@6.0.43

## 3.0.44

### Patch Changes

- ai@6.0.42

## 3.0.43

### Patch Changes

- Updated dependencies [84b6e6d]
  - ai@6.0.41

## 3.0.42

### Patch Changes

- Updated dependencies [ab57783]
  - ai@6.0.40

## 3.0.41

### Patch Changes

- Updated dependencies [4e28ba0]
  - ai@6.0.39

## 3.0.40

### Patch Changes

- ai@6.0.38
- @ai-sdk/provider-utils@4.0.8

## 3.0.39

### Patch Changes

- Updated dependencies [b5dab9b]
  - ai@6.0.37

## 3.0.38

### Patch Changes

- Updated dependencies [46f46e4]
  - @ai-sdk/provider-utils@4.0.7
  - ai@6.0.36

## 3.0.37

### Patch Changes

- Updated dependencies [d7e7f1f]
  - ai@6.0.35

## 3.0.36

### Patch Changes

- Updated dependencies [1b11dcb]
  - ai@6.0.34
  - @ai-sdk/provider-utils@4.0.6

## 3.0.35

### Patch Changes

- Updated dependencies [0ca078c]
  - ai@6.0.33

## 3.0.34

### Patch Changes

- Updated dependencies [ec24401]
  - ai@6.0.32

## 3.0.33

### Patch Changes

- ai@6.0.31

## 3.0.32

### Patch Changes

- Updated dependencies [34d1c8a]
  - @ai-sdk/provider-utils@4.0.5
  - ai@6.0.30

## 3.0.31

### Patch Changes

- Updated dependencies [fdce123]
  - ai@6.0.29

## 3.0.30

### Patch Changes

- Updated dependencies [d4486d2]
  - ai@6.0.28

## 3.0.29

### Patch Changes

- ai@6.0.27

## 3.0.28

### Patch Changes

- 3219eab: feat(react): support async/function headers in useObject

  The `useObject` hook now accepts headers as an async function, enabling dynamic header generation (e.g., fetching auth tokens) without causing the hook to re-render.

  This provides parity with `useChat` and resolves issues with infinite loops when using state-based headers with `useEffect`.

## 3.0.27

### Patch Changes

- Updated dependencies [40d4997]
  - ai@6.0.26

## 3.0.26

### Patch Changes

- Updated dependencies [b64f256]
  - ai@6.0.25

## 3.0.25

### Patch Changes

- Updated dependencies [4f236c8]
  - ai@6.0.24

## 3.0.24

### Patch Changes

- 000a0a6: Fix: ensure `useChat` uses the latest `onToolCall` (and other callbacks) to avoid stale closures.

  Changes:

  - Update `useChat` to use intermediary proxy callbacks that forward to refs, ensuring the latest callbacks are always used without recreating the chat instance.
  - Add a regression test verifying the latest `onToolCall` is invoked after a prop change.

  Related to: https://github.com/vercel/ai/issues/8148

## 3.0.23

### Patch Changes

- Updated dependencies [a4c680a]
- Updated dependencies [8c6f067]
  - ai@6.0.23

## 3.0.22

### Patch Changes

- Updated dependencies [f0d29de]
  - ai@6.0.22

## 3.0.21

### Patch Changes

- Updated dependencies [9667780]
  - ai@6.0.21

## 3.0.20

### Patch Changes

- Updated dependencies [f748c46]
  - ai@6.0.20

## 3.0.19

### Patch Changes

- ai@6.0.19

## 3.0.18

### Patch Changes

- Updated dependencies [d6ec0e2]
  - ai@6.0.18

## 3.0.17

### Patch Changes

- Updated dependencies [af0955e]
  - ai@6.0.17

## 3.0.16

### Patch Changes

- Updated dependencies [81adf59]
  - ai@6.0.16

## 3.0.15

### Patch Changes

- Updated dependencies [3a73fb3]
  - ai@6.0.15

## 3.0.14

### Patch Changes

- Updated dependencies [3f9453f]
  - ai@6.0.14

## 3.0.13

### Patch Changes

- Updated dependencies [e2c445d]
  - ai@6.0.13

## 3.0.12

### Patch Changes

- Updated dependencies [d937c8f]
  - ai@6.0.12
  - @ai-sdk/provider-utils@4.0.4

## 3.0.11

### Patch Changes

- ai@6.0.11

## 3.0.10

### Patch Changes

- Updated dependencies [ae26f95]
  - ai@6.0.10

## 3.0.9

### Patch Changes

- Updated dependencies [4e90233]
  - ai@6.0.9

## 3.0.8

### Patch Changes

- Updated dependencies [0b429d4]
  - @ai-sdk/provider-utils@4.0.3
  - ai@6.0.8

## 3.0.7

### Patch Changes

- ai@6.0.7

## 3.0.6

### Patch Changes

- ai@6.0.6

## 3.0.5

### Patch Changes

- 863d34f: fix: trigger release to update `@latest`
- Updated dependencies [863d34f]
  - ai@6.0.5
  - @ai-sdk/provider-utils@4.0.2

## 3.0.4

### Patch Changes

- ai@6.0.4

## 3.0.3

### Patch Changes

- Updated dependencies [29264a3]
  - @ai-sdk/provider-utils@4.0.1
  - ai@6.0.3

## 3.0.2

### Patch Changes

- Updated dependencies [129ff26]
  - ai@6.0.2

## 3.0.1

### Patch Changes

- ai@6.0.1

## 3.0.0

### Major Changes

- dee8b05: ai SDK 6 beta

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- 4b3b981: Fix subscribeToMessages callback dependency in useChat
- ab1087b: feat(ai): `chat.addToolResult()` is now `chat.addToolOutput()`
- c388279: force update of vulnerable react versions through peer dependency range
- 95f65c2: chore: use import \* from zod/v4
- e8109d3: feat: tool execution approval
- f6f0c5a: chore: remove zod from ui packages
- af65ab6: drop react 19-rc support. Require minimal versions for RSC to address CVE-2025-55182
- 4616b86: chore: update zod peer depenedency version
- a322efa: Added finishReason on useChat onFinish callbck
- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies
  - ai@6.0.0
  - @ai-sdk/provider-utils@4.0.0

## 3.0.0-beta.172

### Patch Changes

- Updated dependencies [ee651d7]
  - ai@6.0.0-beta.169

## 3.0.0-beta.171

### Patch Changes

- ai@6.0.0-beta.168

## 3.0.0-beta.170

### Patch Changes

- Updated dependencies [475189e]
  - ai@6.0.0-beta.167
  - @ai-sdk/provider-utils@4.0.0-beta.59

## 3.0.0-beta.169

### Patch Changes

- Updated dependencies [9f20c87]
  - ai@6.0.0-beta.166

## 3.0.0-beta.168

### Patch Changes

- Updated dependencies [2625a04]
  - ai@6.0.0-beta.165
  - @ai-sdk/provider-utils@4.0.0-beta.58

## 3.0.0-beta.167

### Patch Changes

- Updated dependencies [cbf52cd]
  - ai@6.0.0-beta.164
  - @ai-sdk/provider-utils@4.0.0-beta.57

## 3.0.0-beta.166

### Patch Changes

- ai@6.0.0-beta.163
- @ai-sdk/provider-utils@4.0.0-beta.56

## 3.0.0-beta.165

### Patch Changes

- Updated dependencies [50b70d6]
  - @ai-sdk/provider-utils@4.0.0-beta.55
  - ai@6.0.0-beta.162

## 3.0.0-beta.164

### Patch Changes

- ai@6.0.0-beta.161

## 3.0.0-beta.163

### Patch Changes

- Updated dependencies [9061dc0]
  - @ai-sdk/provider-utils@4.0.0-beta.54
  - ai@6.0.0-beta.160

## 3.0.0-beta.162

### Patch Changes

- Updated dependencies [3071620]
  - ai@6.0.0-beta.159

## 3.0.0-beta.161

### Patch Changes

- ai@6.0.0-beta.158
- @ai-sdk/provider-utils@4.0.0-beta.53

## 3.0.0-beta.160

### Patch Changes

- Updated dependencies [763d04a]
  - @ai-sdk/provider-utils@4.0.0-beta.52
  - ai@6.0.0-beta.157

## 3.0.0-beta.159

### Patch Changes

- Updated dependencies [2406576]
  - ai@6.0.0-beta.156

## 3.0.0-beta.158

### Patch Changes

- Updated dependencies [c1efac4]
  - @ai-sdk/provider-utils@4.0.0-beta.51
  - ai@6.0.0-beta.155

## 3.0.0-beta.157

### Patch Changes

- Updated dependencies [32223c8]
  - @ai-sdk/provider-utils@4.0.0-beta.50
  - ai@6.0.0-beta.154

## 3.0.0-beta.156

### Patch Changes

- Updated dependencies [83e5744]
  - @ai-sdk/provider-utils@4.0.0-beta.49
  - ai@6.0.0-beta.153

## 3.0.0-beta.155

### Patch Changes

- Updated dependencies [960ec8f]
  - @ai-sdk/provider-utils@4.0.0-beta.48
  - ai@6.0.0-beta.152

## 3.0.0-beta.154

### Patch Changes

- Updated dependencies [dcdac8c]
  - ai@6.0.0-beta.151

## 3.0.0-beta.153

### Patch Changes

- Updated dependencies [db62f7d]
  - ai@6.0.0-beta.150

## 3.0.0-beta.152

### Patch Changes

- Updated dependencies [4e2b04d]
  - ai@6.0.0-beta.149

## 3.0.0-beta.151

### Patch Changes

- ai@6.0.0-beta.148

## 3.0.0-beta.150

### Patch Changes

- Updated dependencies [637eaa4]
  - ai@6.0.0-beta.147

## 3.0.0-beta.149

### Patch Changes

- Updated dependencies [e9e157f]
  - @ai-sdk/provider-utils@4.0.0-beta.47
  - ai@6.0.0-beta.146

## 3.0.0-beta.148

### Patch Changes

- ai@6.0.0-beta.145

## 3.0.0-beta.147

### Patch Changes

- Updated dependencies [ab6f01a]
  - ai@6.0.0-beta.144

## 3.0.0-beta.146

### Patch Changes

- c388279: force update of vulnerable react versions through peer dependency range

## 3.0.0-beta.145

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.46
  - ai@6.0.0-beta.143

## 3.0.0-beta.144

### Patch Changes

- Updated dependencies
  - ai@6.0.0-beta.142

## 3.0.0-beta.143

### Patch Changes

- Updated dependencies [b1405bf]
  - ai@6.0.0-beta.141

## 3.0.0-beta.142

### Patch Changes

- Updated dependencies [7fdd89d]
  - ai@6.0.0-beta.140

## 3.0.0-beta.141

### Patch Changes

- Updated dependencies [3bd2689]
  - ai@6.0.0-beta.139
  - @ai-sdk/provider-utils@4.0.0-beta.45

## 3.0.0-beta.140

### Patch Changes

- ai@6.0.0-beta.138
- @ai-sdk/provider-utils@4.0.0-beta.44

## 3.0.0-beta.139

### Patch Changes

- 4b3b981: Fix subscribeToMessages callback dependency in useChat

## 3.0.0-beta.138

### Patch Changes

- Updated dependencies [9ba4324]
  - ai@6.0.0-beta.137

## 3.0.0-beta.137

### Patch Changes

- Updated dependencies [3d83f38]
  - ai@6.0.0-beta.136

## 3.0.0-beta.136

### Patch Changes

- Updated dependencies [afe7093]
  - ai@6.0.0-beta.135

## 3.0.0-beta.135

### Patch Changes

- Updated dependencies [686103c]
  - ai@6.0.0-beta.134

## 3.0.0-beta.134

### Patch Changes

- Updated dependencies [dce03c4]
  - @ai-sdk/provider-utils@4.0.0-beta.43
  - ai@6.0.0-beta.133

## 3.0.0-beta.133

### Patch Changes

- Updated dependencies [af9dab3]
  - ai@6.0.0-beta.132

## 3.0.0-beta.132

### Patch Changes

- Updated dependencies [3ed5519]
  - @ai-sdk/provider-utils@4.0.0-beta.42
  - ai@6.0.0-beta.131

## 3.0.0-beta.131

### Patch Changes

- af65ab6: drop react 19-rc support. Require minimal versions for RSC to address CVE-2025-55182

## 3.0.0-beta.130

### Patch Changes

- Updated dependencies [1bd7d32]
  - @ai-sdk/provider-utils@4.0.0-beta.41
  - ai@6.0.0-beta.130

## 3.0.0-beta.129

### Patch Changes

- Updated dependencies [67a407c]
  - ai@6.0.0-beta.129

## 3.0.0-beta.128

### Patch Changes

- ai@6.0.0-beta.128

## 3.0.0-beta.127

### Patch Changes

- Updated dependencies [614599a]
  - ai@6.0.0-beta.127

## 3.0.0-beta.126

### Patch Changes

- Updated dependencies [b67d224]
  - ai@6.0.0-beta.126

## 3.0.0-beta.125

### Patch Changes

- Updated dependencies [0d6c0d8]
  - ai@6.0.0-beta.125

## 3.0.0-beta.124

### Patch Changes

- Updated dependencies [544d4e8]
  - @ai-sdk/provider-utils@4.0.0-beta.40
  - ai@6.0.0-beta.124

## 3.0.0-beta.123

### Patch Changes

- Updated dependencies [954c356]
  - @ai-sdk/provider-utils@4.0.0-beta.39
  - ai@6.0.0-beta.123

## 3.0.0-beta.122

### Patch Changes

- Updated dependencies [03849b0]
  - @ai-sdk/provider-utils@4.0.0-beta.38
  - ai@6.0.0-beta.122

## 3.0.0-beta.121

### Patch Changes

- ai@6.0.0-beta.121

## 3.0.0-beta.120

### Patch Changes

- Updated dependencies [457318b]
  - ai@6.0.0-beta.120
  - @ai-sdk/provider-utils@4.0.0-beta.37

## 3.0.0-beta.119

### Patch Changes

- Updated dependencies [b59d924]
  - ai@6.0.0-beta.119

## 3.0.0-beta.118

### Patch Changes

- Updated dependencies [8d9e8ad]
  - ai@6.0.0-beta.118
  - @ai-sdk/provider-utils@4.0.0-beta.36

## 3.0.0-beta.117

### Patch Changes

- ai@6.0.0-beta.117
- @ai-sdk/provider-utils@4.0.0-beta.35

## 3.0.0-beta.116

### Patch Changes

- Updated dependencies [4ece5f9]
  - ai@6.0.0-beta.116

## 3.0.0-beta.115

### Patch Changes

- Updated dependencies [7da02d2]
  - ai@6.0.0-beta.115

## 3.0.0-beta.114

### Patch Changes

- Updated dependencies [69768c2]
  - ai@6.0.0-beta.114

## 3.0.0-beta.113

### Patch Changes

- Updated dependencies [79a8e7f]
  - ai@6.0.0-beta.113

## 3.0.0-beta.112

### Patch Changes

- Updated dependencies [e06b663]
  - ai@6.0.0-beta.112

## 3.0.0-beta.111

### Patch Changes

- ai@6.0.0-beta.111

## 3.0.0-beta.110

### Patch Changes

- Updated dependencies [db913bd]
  - ai@6.0.0-beta.110
  - @ai-sdk/provider-utils@4.0.0-beta.34

## 3.0.0-beta.109

### Patch Changes

- Updated dependencies [79ba99f]
  - ai@6.0.0-beta.109

## 3.0.0-beta.108

### Patch Changes

- ai@6.0.0-beta.108

## 3.0.0-beta.107

### Patch Changes

- Updated dependencies [8445d70]
  - ai@6.0.0-beta.107

## 3.0.0-beta.106

### Patch Changes

- ai@6.0.0-beta.106

## 3.0.0-beta.105

### Patch Changes

- ai@6.0.0-beta.105

## 3.0.0-beta.104

### Patch Changes

- Updated dependencies [2d166e4]
  - ai@6.0.0-beta.104

## 3.0.0-beta.103

### Patch Changes

- ai@6.0.0-beta.103

## 3.0.0-beta.102

### Patch Changes

- ai@6.0.0-beta.102

## 3.0.0-beta.101

### Patch Changes

- ai@6.0.0-beta.101

## 3.0.0-beta.100

### Patch Changes

- Updated dependencies [8370068]
  - ai@6.0.0-beta.100

## 3.0.0-beta.99

### Patch Changes

- Updated dependencies [384142c]
  - ai@6.0.0-beta.99

## 3.0.0-beta.98

### Patch Changes

- Updated dependencies [b681d7d]
  - ai@6.0.0-beta.98
  - @ai-sdk/provider-utils@4.0.0-beta.33

## 3.0.0-beta.97

### Patch Changes

- Updated dependencies [32d8dbb]
  - @ai-sdk/provider-utils@4.0.0-beta.32
  - ai@6.0.0-beta.97

## 3.0.0-beta.96

### Patch Changes

- a322efa: Added finishReason on useChat onFinish callbck
- Updated dependencies [a322efa]
  - ai@6.0.0-beta.96

## 3.0.0-beta.95

### Patch Changes

- Updated dependencies [eb8d1cb]
  - ai@6.0.0-beta.95

## 3.0.0-beta.94

### Patch Changes

- ab1087b: feat(ai): `chat.addToolResult()` is now `chat.addToolOutput()`
- Updated dependencies [ab1087b]
  - ai@6.0.0-beta.94

## 3.0.0-beta.93

### Patch Changes

- ai@6.0.0-beta.93
- @ai-sdk/provider-utils@4.0.0-beta.31

## 3.0.0-beta.92

### Patch Changes

- Updated dependencies [97b1d77]
  - ai@6.0.0-beta.92

## 3.0.0-beta.91

### Patch Changes

- Updated dependencies [4f16c37]
  - @ai-sdk/provider-utils@4.0.0-beta.30
  - ai@6.0.0-beta.91

## 3.0.0-beta.90

### Patch Changes

- ai@6.0.0-beta.90
- @ai-sdk/provider-utils@4.0.0-beta.29

## 3.0.0-beta.89

### Patch Changes

- Updated dependencies [d59ce25]
  - ai@6.0.0-beta.89

## 3.0.0-beta.88

### Patch Changes

- Updated dependencies [22ef5c6]
  - ai@6.0.0-beta.88

## 3.0.0-beta.87

### Patch Changes

- Updated dependencies [ca13d26]
  - ai@6.0.0-beta.87

## 3.0.0-beta.86

### Patch Changes

- Updated dependencies [36b175c]
  - ai@6.0.0-beta.86

## 3.0.0-beta.85

### Patch Changes

- ai@6.0.0-beta.85

## 3.0.0-beta.84

### Patch Changes

- Updated dependencies [016b111]
  - @ai-sdk/provider-utils@4.0.0-beta.28
  - ai@6.0.0-beta.84

## 3.0.0-beta.83

### Patch Changes

- Updated dependencies [e1f6e8e]
  - ai@6.0.0-beta.83

## 3.0.0-beta.82

### Patch Changes

- Updated dependencies [37c58a0]
  - ai@6.0.0-beta.82
  - @ai-sdk/provider-utils@4.0.0-beta.27

## 3.0.0-beta.81

### Patch Changes

- ai@6.0.0-beta.81

## 3.0.0-beta.80

### Patch Changes

- Updated dependencies [9524761]
  - ai@6.0.0-beta.80

## 3.0.0-beta.79

### Patch Changes

- Updated dependencies [d1bdadb]
  - ai@6.0.0-beta.79
  - @ai-sdk/provider-utils@4.0.0-beta.26

## 3.0.0-beta.78

### Patch Changes

- ai@6.0.0-beta.78
- @ai-sdk/provider-utils@4.0.0-beta.25

## 3.0.0-beta.77

### Patch Changes

- Updated dependencies [0c3b58b]
  - ai@6.0.0-beta.77
  - @ai-sdk/provider-utils@4.0.0-beta.24

## 3.0.0-beta.76

### Patch Changes

- Updated dependencies [a755db5]
  - ai@6.0.0-beta.76
  - @ai-sdk/provider-utils@4.0.0-beta.23

## 3.0.0-beta.75

### Patch Changes

- Updated dependencies
  - ai@6.0.0-beta.75
  - @ai-sdk/provider-utils@4.0.0-beta.22

## 3.0.0-beta.74

### Patch Changes

- Updated dependencies [293a6b7]
  - @ai-sdk/provider-utils@4.0.0-beta.21
  - ai@6.0.0-beta.74

## 3.0.0-beta.73

### Patch Changes

- Updated dependencies [754df61]
  - ai@6.0.0-beta.73

## 3.0.0-beta.72

### Patch Changes

- Updated dependencies [eca63f3]
  - ai@6.0.0-beta.72

## 3.0.0-beta.71

### Patch Changes

- Updated dependencies [077aea3]
  - ai@6.0.0-beta.71

## 3.0.0-beta.70

### Patch Changes

- Updated dependencies [d7bae86]
  - ai@6.0.0-beta.70

## 3.0.0-beta.69

### Patch Changes

- Updated dependencies [d5b25ee]
  - ai@6.0.0-beta.69

## 3.0.0-beta.68

### Patch Changes

- Updated dependencies [9b83947]
  - ai@6.0.0-beta.68

## 3.0.0-beta.67

### Patch Changes

- ai@6.0.0-beta.67

## 3.0.0-beta.66

### Patch Changes

- Updated dependencies
  - ai@6.0.0-beta.66
  - @ai-sdk/provider-utils@4.0.0-beta.20

## 3.0.0-beta.65

### Patch Changes

- Updated dependencies [dce4e7b]
  - ai@6.0.0-beta.65

## 3.0.0-beta.64

### Patch Changes

- Updated dependencies [2d28066]
  - ai@6.0.0-beta.64

## 3.0.0-beta.63

### Patch Changes

- Updated dependencies [a7da2b6]
  - ai@6.0.0-beta.63

## 3.0.0-beta.62

### Patch Changes

- Updated dependencies [95b77e2]
  - ai@6.0.0-beta.62

## 3.0.0-beta.61

### Patch Changes

- Updated dependencies [c98373a]
  - ai@6.0.0-beta.61

## 3.0.0-beta.60

### Patch Changes

- Updated dependencies [2b49dae]
  - ai@6.0.0-beta.60

## 3.0.0-beta.59

### Patch Changes

- Updated dependencies [e062079]
  - ai@6.0.0-beta.59

## 3.0.0-beta.58

### Patch Changes

- Updated dependencies [a417a34]
  - ai@6.0.0-beta.58

## 3.0.0-beta.57

### Patch Changes

- Updated dependencies [61f7b0f]
  - ai@6.0.0-beta.57

## 3.0.0-beta.56

### Patch Changes

- Updated dependencies [3794514]
  - @ai-sdk/provider-utils@4.0.0-beta.19
  - ai@6.0.0-beta.56

## 3.0.0-beta.55

### Patch Changes

- Updated dependencies [42cf7ed]
  - ai@6.0.0-beta.55

## 3.0.0-beta.54

### Patch Changes

- Updated dependencies [9388ff1]
  - ai@6.0.0-beta.54

## 3.0.0-beta.53

### Patch Changes

- ai@6.0.0-beta.53

## 3.0.0-beta.52

### Patch Changes

- ai@6.0.0-beta.52

## 3.0.0-beta.51

### Patch Changes

- Updated dependencies [5e313e3]
  - ai@6.0.0-beta.51

## 3.0.0-beta.50

### Patch Changes

- Updated dependencies
  - ai@6.0.0-beta.50
  - @ai-sdk/provider-utils@4.0.0-beta.18

## 3.0.0-beta.49

### Patch Changes

- Updated dependencies [703459a]
  - @ai-sdk/provider-utils@4.0.0-beta.17
  - ai@6.0.0-beta.49

## 3.0.0-beta.48

### Patch Changes

- Updated dependencies [7f2c9b6]
  - ai@6.0.0-beta.48

## 3.0.0-beta.47

### Patch Changes

- Updated dependencies [c62ecf0]
  - ai@6.0.0-beta.47

## 3.0.0-beta.46

### Patch Changes

- ai@6.0.0-beta.46

## 3.0.0-beta.45

### Patch Changes

- Updated dependencies [48454ab]
  - ai@6.0.0-beta.45

## 3.0.0-beta.44

### Patch Changes

- Updated dependencies [2b1bf9d]
  - ai@6.0.0-beta.44

## 3.0.0-beta.43

### Patch Changes

- Updated dependencies [27e8c3a]
  - ai@6.0.0-beta.43

## 3.0.0-beta.42

### Patch Changes

- Updated dependencies [6306603]
  - @ai-sdk/provider-utils@4.0.0-beta.16
  - ai@6.0.0-beta.42

## 3.0.0-beta.41

### Patch Changes

- Updated dependencies [f0b2157]
  - @ai-sdk/provider-utils@4.0.0-beta.15
  - ai@6.0.0-beta.41

## 3.0.0-beta.40

### Patch Changes

- Updated dependencies [3b1d015]
  - @ai-sdk/provider-utils@4.0.0-beta.14
  - ai@6.0.0-beta.40

## 3.0.0-beta.39

### Patch Changes

- f6f0c5a: chore: remove zod from ui packages
- Updated dependencies [f6f0c5a]
  - ai@6.0.0-beta.39

## 3.0.0-beta.38

### Patch Changes

- Updated dependencies [d116b4b]
  - @ai-sdk/provider-utils@4.0.0-beta.13
  - ai@6.0.0-beta.38

## 3.0.0-beta.37

### Patch Changes

- Updated dependencies [7e32fea]
  - @ai-sdk/provider-utils@4.0.0-beta.12
  - ai@6.0.0-beta.37

## 3.0.0-beta.36

### Patch Changes

- ai@6.0.0-beta.36

## 3.0.0-beta.35

### Patch Changes

- ai@6.0.0-beta.35

## 3.0.0-beta.34

### Patch Changes

- Updated dependencies [bb10a89]
  - ai@6.0.0-beta.34

## 3.0.0-beta.33

### Patch Changes

- Updated dependencies [f733285]
  - ai@6.0.0-beta.33

## 3.0.0-beta.32

### Patch Changes

- Updated dependencies [7e4649f]
  - ai@6.0.0-beta.32

## 3.0.0-beta.31

### Patch Changes

- 95f65c2: chore: use import \* from zod/v4
- Updated dependencies
  - @ai-sdk/provider-utils@4.0.0-beta.11
  - ai@6.0.0-beta.31

## 3.0.0-beta.30

### Patch Changes

- ai@6.0.0-beta.30

## 3.0.0-beta.29

### Major Changes

- dee8b05: ai SDK 6 beta

### Patch Changes

- Updated dependencies [dee8b05]
  - ai@6.0.0-beta.29
  - @ai-sdk/provider-utils@4.0.0-beta.10

## 2.1.0-beta.28

### Patch Changes

- Updated dependencies [521c537]
  - @ai-sdk/provider-utils@3.1.0-beta.9
  - ai@5.1.0-beta.28

## 2.1.0-beta.27

### Patch Changes

- Updated dependencies [e06565c]
  - @ai-sdk/provider-utils@3.1.0-beta.8
  - ai@5.1.0-beta.27

## 2.1.0-beta.26

### Patch Changes

- Updated dependencies [c99da05]
  - ai@5.1.0-beta.26

## 2.1.0-beta.25

### Patch Changes

- Updated dependencies [457f1c6]
  - ai@5.1.0-beta.25

## 2.1.0-beta.24

### Patch Changes

- Updated dependencies [90e5bdd]
  - ai@5.1.0-beta.24

## 2.1.0-beta.23

### Patch Changes

- ai@5.1.0-beta.23

## 2.1.0-beta.22

### Patch Changes

- e8109d3: feat: tool execution approval
- Updated dependencies
  - ai@5.1.0-beta.22
  - @ai-sdk/provider-utils@3.1.0-beta.7

## 2.1.0-beta.21

### Patch Changes

- ai@5.1.0-beta.21

## 2.1.0-beta.20

### Patch Changes

- Updated dependencies [846e80e]
  - ai@5.1.0-beta.20

## 2.1.0-beta.19

### Patch Changes

- Updated dependencies
  - ai@5.1.0-beta.19

## 2.1.0-beta.18

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.1.0-beta.6
  - ai@5.1.0-beta.18

## 2.1.0-beta.17

### Patch Changes

- ai@5.1.0-beta.17

## 2.1.0-beta.16

### Patch Changes

- Updated dependencies [14ca35d]
  - ai@5.1.0-beta.16

## 2.1.0-beta.15

### Patch Changes

- ai@5.1.0-beta.15

## 2.1.0-beta.14

### Patch Changes

- 10c1322: fix: moved dependency `@ai-sdk/test-server` to devDependencies
- Updated dependencies
  - ai@5.1.0-beta.14
  - @ai-sdk/provider-utils@3.1.0-beta.5

## 2.1.0-beta.13

### Patch Changes

- Updated dependencies [1c2a4c1]
  - ai@5.1.0-beta.13

## 2.1.0-beta.12

### Patch Changes

- ai@5.1.0-beta.12

## 2.1.0-beta.11

### Patch Changes

- 4616b86: chore: update zod peer depenedency version
- Updated dependencies [4616b86]
  - @ai-sdk/provider-utils@3.1.0-beta.4
  - ai@5.1.0-beta.11

## 2.1.0-beta.10

### Patch Changes

- Updated dependencies [8c98371]
  - ai@5.1.0-beta.10

## 2.1.0-beta.9

### Patch Changes

- Updated dependencies
  - ai@5.1.0-beta.9
  - @ai-sdk/provider-utils@3.1.0-beta.3

## 2.1.0-beta.8

### Patch Changes

- Updated dependencies [7eca093]
  - ai@5.1.0-beta.8

## 2.1.0-beta.7

### Patch Changes

- Updated dependencies [5a4e732]
  - ai@5.1.0-beta.7

## 2.1.0-beta.6

### Patch Changes

- Updated dependencies [0c4822d]
  - ai@5.1.0-beta.6
  - @ai-sdk/provider-utils@3.1.0-beta.2

## 2.1.0-beta.5

### Patch Changes

- ai@5.1.0-beta.5

## 2.1.0-beta.4

### Patch Changes

- ai@5.1.0-beta.4

## 2.1.0-beta.3

### Patch Changes

- ai@5.1.0-beta.3

## 2.1.0-beta.2

### Patch Changes

- Updated dependencies
  - @ai-sdk/test-server@1.0.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.1
  - ai@5.1.0-beta.2

## 2.1.0-beta.1

### Patch Changes

- Updated dependencies [a7f6f81]
  - ai@5.1.0-beta.1

## 2.1.0-beta.0

### Minor Changes

- 78928cb: release: start 5.1 beta

### Patch Changes

- Updated dependencies [78928cb]
  - ai@5.1.0-beta.0
  - @ai-sdk/provider-utils@3.1.0-beta.0

## 2.0.45

### Patch Changes

- Updated dependencies
  - ai@5.0.45

## 2.0.44

### Patch Changes

- ai@5.0.44

## 2.0.43

### Patch Changes

- Updated dependencies [0294b58]
  - @ai-sdk/provider-utils@3.0.9
  - ai@5.0.43

## 2.0.42

### Patch Changes

- Updated dependencies [de5c066]
  - ai@5.0.42

## 2.0.41

### Patch Changes

- Updated dependencies [cd91e4b]
  - ai@5.0.41

## 2.0.40

### Patch Changes

- ai@5.0.40

## 2.0.39

### Patch Changes

- Updated dependencies [a0a725f]
  - ai@5.0.39

## 2.0.38

### Patch Changes

- ai@5.0.38

## 2.0.37

### Patch Changes

- Updated dependencies [d6785d7]
  - ai@5.0.37

## 2.0.36

### Patch Changes

- Updated dependencies [ccc2ded]
  - ai@5.0.36

## 2.0.35

### Patch Changes

- Updated dependencies [99c946a]
  - ai@5.0.35

## 2.0.34

### Patch Changes

- ai@5.0.34

## 2.0.33

### Patch Changes

- ai@5.0.33

## 2.0.32

### Patch Changes

- ai@5.0.32

## 2.0.31

### Patch Changes

- Updated dependencies [99964ed]
  - @ai-sdk/provider-utils@3.0.8
  - ai@5.0.31

## 2.0.30

### Patch Changes

- Updated dependencies [7fcc6be]
  - ai@5.0.30

## 2.0.29

### Patch Changes

- Updated dependencies [e0e9449]
  - ai@5.0.29

## 2.0.28

### Patch Changes

- Updated dependencies
  - ai@5.0.28

## 2.0.27

### Patch Changes

- Updated dependencies [ca40fac]
  - ai@5.0.27

## 2.0.26

### Patch Changes

- Updated dependencies [33cf848]
  - ai@5.0.26

## 2.0.25

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.7
  - ai@5.0.25

## 2.0.24

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.6
  - ai@5.0.24

## 2.0.23

### Patch Changes

- Updated dependencies
  - ai@5.0.23

## 2.0.22

### Patch Changes

- ai@5.0.22

## 2.0.21

### Patch Changes

- Updated dependencies
  - ai@5.0.21
  - @ai-sdk/provider-utils@3.0.5

## 2.0.20

### Patch Changes

- Updated dependencies [8a87693]
  - ai@5.0.20

## 2.0.19

### Patch Changes

- Updated dependencies [8da6e9c]
  - ai@5.0.19

## 2.0.18

### Patch Changes

- ai@5.0.18

## 2.0.17

### Patch Changes

- Updated dependencies
  - ai@5.0.17

## 2.0.16

### Patch Changes

- Updated dependencies [68751f9]
  - @ai-sdk/provider-utils@3.0.4
  - ai@5.0.16

## 2.0.15

### Patch Changes

- Updated dependencies [ca4f68f]
  - ai@5.0.15

## 2.0.14

### Patch Changes

- Updated dependencies [7729e32]
  - ai@5.0.14

## 2.0.13

### Patch Changes

- Updated dependencies
  - ai@5.0.13

## 2.0.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.3
  - ai@5.0.12

## 2.0.11

### Patch Changes

- Updated dependencies
  - ai@5.0.11
  - @ai-sdk/provider-utils@3.0.2

## 2.0.10

### Patch Changes

- Updated dependencies [63a5dc5]
  - ai@5.0.10

## 2.0.9

### Patch Changes

- Updated dependencies [afd5c2a]
  - ai@5.0.9

## 2.0.8

### Patch Changes

- ai@5.0.8

## 2.0.7

### Patch Changes

- Updated dependencies [8e72304]
  - ai@5.0.7

## 2.0.6

### Patch Changes

- Updated dependencies [d983eee]
  - ai@5.0.6

## 2.0.5

### Patch Changes

- ai@5.0.5

## 2.0.4

### Patch Changes

- ai@5.0.4

## 2.0.3

### Patch Changes

- Updated dependencies [90d212f]
  - @ai-sdk/provider-utils@3.0.1
  - ai@5.0.3

## 2.0.2

### Patch Changes

- Updated dependencies
  - ai@5.0.2

## 2.0.1

### Patch Changes

- Updated dependencies [4d0c108]
  - ai@5.0.1

## 2.0.0

### Major Changes

- 0a710d8: feat (ui): typed tool parts in ui messages
- d5f588f: AI SDK 5
- 496bbc1: chore (ui): inline/remove ChatRequest type
- 40acf9b: feat (ui): introduce ChatStore and ChatTransport
- 98f25e5: chore (ui): remove managed chat inputs
- 9477ebb: chore (ui): remove useAssistant hook (**breaking change**)
- 901df02: feat (ui): use UI_MESSAGE generic

### Patch Changes

- d1410bb: fix (ai/react): chat instance recreation in useChat
- 376a7d1: fix message subscription out of sync when chat id changes after mount
- 6a0ff37: fix (react): integrate addToolResult into UseChatHelpers type without intersection
- c34ccd7: feat (ui/react): support resuming an ongoing stream
- 995baa0: fix (react): structuredClone message in replaceMessage
- 6b14724: chore (ai/react): add experimental throttle back to useChat
- ac34802: Add clear object function to React and Angular packages
- d1a034f: feature: using Zod 4 for internal stuff
- ae0dc0a: feat (ui/react): add resume flag to useChat
- b34c1c0: fix(react): stabilize setMessages in useChat
- 205077b: fix: improve Zod compatibility
- f2c7f19: feat (ui): add Chat.clearError()
- Updated dependencies
  - ai@5.0.0
  - @ai-sdk/provider-utils@3.0.0

## 2.0.0-beta.34

### Patch Changes

- f2c7f19: feat (ui): add Chat.clearError()
- Updated dependencies
  - ai@5.0.0-beta.34
  - @ai-sdk/provider-utils@3.0.0-beta.10

## 2.0.0-beta.33

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.33
  - @ai-sdk/provider-utils@3.0.0-beta.9

## 2.0.0-beta.32

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.32

## 2.0.0-beta.31

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.31
  - @ai-sdk/provider-utils@3.0.0-beta.8

## 2.0.0-beta.30

### Patch Changes

- ai@5.0.0-beta.30

## 2.0.0-beta.29

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.7
  - ai@5.0.0-beta.29

## 2.0.0-beta.28

### Patch Changes

- ac34802: Add clear object function to React and Angular packages
- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-beta.6
  - ai@5.0.0-beta.28

## 2.0.0-beta.27

### Patch Changes

- Updated dependencies [d5ae088]
  - ai@5.0.0-beta.27

## 2.0.0-beta.26

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.26

## 2.0.0-beta.25

### Patch Changes

- ai@5.0.0-beta.25

## 2.0.0-beta.24

### Patch Changes

- 376a7d1: fix message subscription out of sync when chat id changes after mount
- Updated dependencies
  - ai@5.0.0-beta.24
  - @ai-sdk/provider-utils@3.0.0-beta.5

## 2.0.0-beta.23

### Patch Changes

- Updated dependencies [89ba235]
  - ai@5.0.0-beta.23

## 2.0.0-beta.22

### Patch Changes

- 205077b: fix: improve Zod compatibility
- Updated dependencies
  - ai@5.0.0-beta.22
  - @ai-sdk/provider-utils@3.0.0-beta.4

## 2.0.0-beta.21

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.21

## 2.0.0-beta.20

### Patch Changes

- Updated dependencies [4c8f834]
  - ai@5.0.0-beta.20

## 2.0.0-beta.19

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.19
  - @ai-sdk/provider-utils@3.0.0-beta.3

## 2.0.0-beta.18

### Patch Changes

- b34c1c0: fix(react): stabilize setMessages in useChat
- Updated dependencies
  - ai@5.0.0-beta.18

## 2.0.0-beta.17

### Patch Changes

- ai@5.0.0-beta.17

## 2.0.0-beta.16

### Patch Changes

- ai@5.0.0-beta.16

## 2.0.0-beta.15

### Patch Changes

- Updated dependencies [8e31d46]
  - ai@5.0.0-beta.15

## 2.0.0-beta.14

### Patch Changes

- ai@5.0.0-beta.14

## 2.0.0-beta.13

### Patch Changes

- d1410bb: fix (ai/react): chat instance recreation in useChat
- Updated dependencies
  - ai@5.0.0-beta.13

## 2.0.0-beta.12

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.12

## 2.0.0-beta.11

### Patch Changes

- Updated dependencies [9e40cbe]
  - ai@5.0.0-beta.11

## 2.0.0-beta.10

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.10

## 2.0.0-beta.9

### Patch Changes

- Updated dependencies [86cfc72]
  - ai@5.0.0-beta.9

## 2.0.0-beta.8

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.8

## 2.0.0-beta.7

### Patch Changes

- Updated dependencies [60132dd]
  - ai@5.0.0-beta.7

## 2.0.0-beta.6

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.6

## 2.0.0-beta.5

### Patch Changes

- Updated dependencies [4f3e637]
  - ai@5.0.0-beta.5

## 2.0.0-beta.4

### Patch Changes

- Updated dependencies [09f41ac]
  - ai@5.0.0-beta.4

## 2.0.0-beta.3

### Patch Changes

- ai@5.0.0-beta.3

## 2.0.0-beta.2

### Patch Changes

- d1a034f: feature: using Zod 4 for internal stuff
- Updated dependencies
  - ai@5.0.0-beta.2
  - @ai-sdk/provider-utils@3.0.0-beta.2

## 2.0.0-beta.1

### Patch Changes

- Updated dependencies
  - ai@5.0.0-beta.1
  - @ai-sdk/provider-utils@3.0.0-beta.1

## 2.0.0-alpha.15

### Patch Changes

- ae0dc0a: feat (ui/react): add resume flag to useChat
- Updated dependencies
  - ai@5.0.0-alpha.15
  - @ai-sdk/provider-utils@3.0.0-alpha.15

## 2.0.0-alpha.14

### Patch Changes

- 995baa0: fix (react): structuredClone message in replaceMessage
- Updated dependencies [63f9e9b]
  - ai@5.0.0-alpha.14
  - @ai-sdk/provider-utils@3.0.0-alpha.14

## 2.0.0-alpha.13

### Major Changes

- 0a710d8: feat (ui): typed tool parts in ui messages
- 901df02: feat (ui): use UI_MESSAGE generic

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.13
  - @ai-sdk/provider-utils@3.0.0-alpha.13

## 2.0.0-alpha.12

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.12
  - @ai-sdk/provider-utils@3.0.0-alpha.12

## 2.0.0-alpha.11

### Patch Changes

- Updated dependencies [e8324c5]
  - ai@5.0.0-alpha.11
  - @ai-sdk/provider-utils@3.0.0-alpha.11

## 2.0.0-alpha.10

### Major Changes

- 98f25e5: chore (ui): remove managed chat inputs

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.10
  - @ai-sdk/provider-utils@3.0.0-alpha.10

## 2.0.0-alpha.9

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.9
  - @ai-sdk/provider-utils@3.0.0-alpha.9

## 2.0.0-alpha.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-alpha.8
  - ai@5.0.0-alpha.8

## 2.0.0-alpha.7

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.7
  - @ai-sdk/provider-utils@3.0.0-alpha.7

## 2.0.0-alpha.6

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.6
  - @ai-sdk/provider-utils@3.0.0-alpha.6

## 2.0.0-alpha.5

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.5

## 2.0.0-alpha.4

### Patch Changes

- 6b14724: chore (ai/react): add experimental throttle back to useChat
- Updated dependencies
  - ai@5.0.0-alpha.4
  - @ai-sdk/provider-utils@3.0.0-alpha.4

## 2.0.0-alpha.3

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.3
  - @ai-sdk/provider-utils@3.0.0-alpha.3

## 2.0.0-alpha.2

### Patch Changes

- Updated dependencies [82aa95d]
  - ai@5.0.0-alpha.2
  - @ai-sdk/provider-utils@3.0.0-alpha.2

## 2.0.0-alpha.1

### Patch Changes

- Updated dependencies
  - ai@5.0.0-alpha.1
  - @ai-sdk/provider-utils@3.0.0-alpha.1

## 2.0.0-canary.23

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.24
  - @ai-sdk/provider-utils@3.0.0-canary.19

## 2.0.0-canary.22

### Major Changes

- 40acf9b: feat (ui): introduce ChatStore and ChatTransport

### Patch Changes

- Updated dependencies [40acf9b]
  - @ai-sdk/provider-utils@3.0.0-canary.18
  - ai@5.0.0-canary.23

## 2.0.0-canary.21

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.22

## 2.0.0-canary.20

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.21
  - @ai-sdk/provider-utils@3.0.0-canary.17

## 2.0.0-canary.19

### Major Changes

- 496bbc1: chore (ui): inline/remove ChatRequest type

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.20
  - @ai-sdk/provider-utils@3.0.0-canary.16

## 2.0.0-canary.18

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.19

## 2.0.0-canary.17

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.15
  - ai@5.0.0-canary.18

## 2.0.0-canary.16

### Patch Changes

- c34ccd7: feat (ui/react): support resuming an ongoing stream
- Updated dependencies
  - ai@5.0.0-canary.17
  - @ai-sdk/provider-utils@3.0.0-canary.14

## 2.0.0-canary.15

### Patch Changes

- 6a0ff37: fix (react): integrate addToolResult into UseChatHelpers type without intersection
- Updated dependencies
  - ai@5.0.0-canary.16

## 2.0.0-canary.14

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.15
  - @ai-sdk/provider-utils@3.0.0-canary.13

## 2.0.0-canary.13

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.14
  - @ai-sdk/provider-utils@3.0.0-canary.12

## 2.0.0-canary.12

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.13
  - @ai-sdk/provider-utils@3.0.0-canary.11

## 2.0.0-canary.11

### Patch Changes

- ai@5.0.0-canary.12
- @ai-sdk/provider-utils@3.0.0-canary.10

## 2.0.0-canary.10

### Patch Changes

- Updated dependencies [8e64e9c]
  - ai@5.0.0-canary.11
  - @ai-sdk/provider-utils@3.0.0-canary.9

## 2.0.0-canary.9

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.10

## 2.0.0-canary.8

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.9
  - @ai-sdk/provider-utils@3.0.0-canary.8

## 2.0.0-canary.7

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.8
  - @ai-sdk/provider-utils@3.0.0-canary.7

## 2.0.0-canary.6

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.7
  - @ai-sdk/provider-utils@3.0.0-canary.6

## 2.0.0-canary.5

### Patch Changes

- ai@5.0.0-canary.6
- @ai-sdk/provider-utils@3.0.0-canary.5

## 2.0.0-canary.4

### Patch Changes

- Updated dependencies
  - ai@5.0.0-canary.5
  - @ai-sdk/provider-utils@3.0.0-canary.4

## 2.0.0-canary.3

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.3
  - @ai-sdk/ui-utils@2.0.0-canary.3

## 2.0.0-canary.2

### Patch Changes

- @ai-sdk/provider-utils@3.0.0-canary.2
- @ai-sdk/ui-utils@2.0.0-canary.2

## 2.0.0-canary.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.1
  - @ai-sdk/ui-utils@2.0.0-canary.1

## 2.0.0-canary.0

### Major Changes

- d5f588f: AI SDK 5
- 9477ebb: chore (ui): remove useAssistant hook (**breaking change**)

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@3.0.0-canary.0
  - @ai-sdk/ui-utils@2.0.0-canary.0

## 1.2.5

### Patch Changes

- a043b14: fix (ui): prevent early addToolResult submission
- Updated dependencies [28be004]
  - @ai-sdk/provider-utils@2.2.3
  - @ai-sdk/ui-utils@1.2.4

## 1.2.4

### Patch Changes

- Updated dependencies [b01120e]
  - @ai-sdk/provider-utils@2.2.2
  - @ai-sdk/ui-utils@1.2.3

## 1.2.3

### Patch Changes

- Updated dependencies [65243ce]
  - @ai-sdk/ui-utils@1.2.2

## 1.2.2

### Patch Changes

- d92fa29: feat: add credentials support to experimental useObject and StructuredObject

## 1.2.1

### Patch Changes

- Updated dependencies [f10f0fa]
  - @ai-sdk/provider-utils@2.2.1
  - @ai-sdk/ui-utils@1.2.1

## 1.2.0

### Minor Changes

- 5bc638d: AI SDK 4.2

### Patch Changes

- Updated dependencies [5bc638d]
  - @ai-sdk/provider-utils@2.2.0
  - @ai-sdk/ui-utils@1.2.0

## 1.1.25

### Patch Changes

- Updated dependencies [d0c4659]
  - @ai-sdk/provider-utils@2.1.15
  - @ai-sdk/ui-utils@1.1.21

## 1.1.24

### Patch Changes

- @ai-sdk/provider-utils@2.1.14
- @ai-sdk/ui-utils@1.1.20

## 1.1.23

### Patch Changes

- @ai-sdk/provider-utils@2.1.13
- @ai-sdk/ui-utils@1.1.19

## 1.1.22

### Patch Changes

- Updated dependencies [1531959]
  - @ai-sdk/provider-utils@2.1.12
  - @ai-sdk/ui-utils@1.1.18

## 1.1.21

### Patch Changes

- @ai-sdk/provider-utils@2.1.11
- @ai-sdk/ui-utils@1.1.17

## 1.1.20

### Patch Changes

- 6255fbc: fix (ai/react): update messages when initialMessages changes

## 1.1.19

### Patch Changes

- da5c734: fix (react): infinite re-render caused by fillMessageParts

## 1.1.18

### Patch Changes

- Updated dependencies [ddf9740]
  - @ai-sdk/ui-utils@1.1.16
  - @ai-sdk/provider-utils@2.1.10

## 1.1.17

### Patch Changes

- @ai-sdk/provider-utils@2.1.9
- @ai-sdk/ui-utils@1.1.15

## 1.1.16

### Patch Changes

- 60c3220: fix (ui): set status to ready after stream was aborted

## 1.1.15

### Patch Changes

- c43df41: feat (ui): add useChat status

## 1.1.14

### Patch Changes

- Updated dependencies [2e898b4]
  - @ai-sdk/provider-utils@2.1.8
  - @ai-sdk/ui-utils@1.1.14

## 1.1.13

### Patch Changes

- Updated dependencies [3ff4ef8]
  - @ai-sdk/provider-utils@2.1.7
  - @ai-sdk/ui-utils@1.1.13

## 1.1.12

### Patch Changes

- Updated dependencies [166e09e]
  - @ai-sdk/ui-utils@1.1.12

## 1.1.11

### Patch Changes

- Updated dependencies [318b351]
  - @ai-sdk/ui-utils@1.1.11

## 1.1.10

### Patch Changes

- bcc61d4: feat (ui): introduce message parts for useChat
- Updated dependencies [bcc61d4]
  - @ai-sdk/ui-utils@1.1.10

## 1.1.9

### Patch Changes

- Updated dependencies [6b8cc14]
  - @ai-sdk/ui-utils@1.1.9

## 1.1.8

### Patch Changes

- @ai-sdk/provider-utils@2.1.6
- @ai-sdk/ui-utils@1.1.8

## 1.1.7

### Patch Changes

- 0d2d9bf: fix (ui): empty submits (with allowEmptySubmit) create user messages
- 0d2d9bf: fix (ui): single assistant message with multiple tool steps
- Updated dependencies [0d2d9bf]
  - @ai-sdk/ui-utils@1.1.7

## 1.1.6

### Patch Changes

- Updated dependencies [3a602ca]
  - @ai-sdk/provider-utils@2.1.5
  - @ai-sdk/ui-utils@1.1.6

## 1.1.5

### Patch Changes

- Updated dependencies [066206e]
  - @ai-sdk/provider-utils@2.1.4
  - @ai-sdk/ui-utils@1.1.5

## 1.1.4

### Patch Changes

- Updated dependencies [39e5c1f]
  - @ai-sdk/provider-utils@2.1.3
  - @ai-sdk/ui-utils@1.1.4

## 1.1.3

### Patch Changes

- Updated dependencies [9ce598c]
  - @ai-sdk/ui-utils@1.1.3

## 1.1.2

### Patch Changes

- 6f4d063: fix (ai/react): cache addToolResult in useChat
- Updated dependencies [ed012d2]
  - @ai-sdk/provider-utils@2.1.2
  - @ai-sdk/ui-utils@1.1.2

## 1.1.1

### Patch Changes

- Updated dependencies
  - @ai-sdk/ui-utils@1.1.1
  - @ai-sdk/provider-utils@2.1.1

## 1.1.0

### Minor Changes

- 62ba5ad: release: AI SDK 4.1

### Patch Changes

- Updated dependencies [62ba5ad]
  - @ai-sdk/provider-utils@2.1.0
  - @ai-sdk/ui-utils@1.1.0

## 1.0.14

### Patch Changes

- 44f04d5: feat (ai/react): expose chat id in experimental_prepareRequestBody

## 1.0.13

### Patch Changes

- Updated dependencies [33592d2]
  - @ai-sdk/ui-utils@1.0.12

## 1.0.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.8
  - @ai-sdk/ui-utils@1.0.11

## 1.0.11

### Patch Changes

- 37f4510: feat (ui): expose useChat id and send it to the server
- Updated dependencies [37f4510]
  - @ai-sdk/ui-utils@1.0.10

## 1.0.10

### Patch Changes

- Updated dependencies
  - @ai-sdk/ui-utils@1.0.9

## 1.0.9

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.7
  - @ai-sdk/ui-utils@1.0.8

## 1.0.8

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.6
  - @ai-sdk/ui-utils@1.0.7

## 1.0.7

### Patch Changes

- Updated dependencies [5ed5e45]
  - @ai-sdk/provider-utils@2.0.5
  - @ai-sdk/ui-utils@1.0.6

## 1.0.6

### Patch Changes

- @ai-sdk/provider-utils@2.0.4
- @ai-sdk/ui-utils@1.0.5

## 1.0.5

### Patch Changes

- Updated dependencies [0984f0b]
  - @ai-sdk/provider-utils@2.0.3
  - @ai-sdk/ui-utils@1.0.4

## 1.0.4

### Patch Changes

- 953469c: chore (ui): extract prepareAttachmentsForRequest
- Updated dependencies
  - @ai-sdk/ui-utils@1.0.3

## 1.0.3

### Patch Changes

- 630ac31: fix (ui): set tool invocation state to "result" when calling addToolResult

## 1.0.2

### Patch Changes

- Updated dependencies [88b364b]
  - @ai-sdk/ui-utils@1.0.2
  - @ai-sdk/provider-utils@2.0.2

## 1.0.1

### Patch Changes

- Updated dependencies [c3ab5de]
  - @ai-sdk/provider-utils@2.0.1
  - @ai-sdk/ui-utils@1.0.1

## 1.0.0

### Major Changes

- e117b54: chore (ui): remove deprecated useChat roundtrip options
- 8bf5756: chore: remove legacy function/tool calling
- d3ae4f6: chore (ui/react): remove useObject setInput helper
- 68d30e9: chore (ui/react): remove experimental_addToolResult
- 7814c4b: chore (ui): remove streamMode setting from useChat & useCompletion
- ca3e586: chore (ui): remove experimental_useAssistant export
- fe4f109: chore (ui): set default value of useChat keepLastMessageOnError to true
- 84edae5: chore (release): bump ui package versions for 4.0 release

### Patch Changes

- 79c6dd9: fix (ui): remove unnecessary calls to mutateStreamData in useChat
- 04d3747: chore (ui-utils): restructure processAssistantMessage
- Updated dependencies
  - @ai-sdk/ui-utils@1.0.0
  - @ai-sdk/provider-utils@2.0.0

## 1.0.0-canary.9

### Patch Changes

- 79c6dd9: fix (ui): remove unnecessary calls to mutateStreamData in useChat
- 04d3747: chore (ui-utils): restructure processAssistantMessage
- Updated dependencies [04d3747]
  - @ai-sdk/ui-utils@1.0.0-canary.9

## 1.0.0-canary.8

### Patch Changes

- Updated dependencies [b053413]
  - @ai-sdk/ui-utils@1.0.0-canary.8

## 1.0.0-canary.7

### Major Changes

- fe4f109: chore (ui): set default value of useChat keepLastMessageOnError to true

### Patch Changes

- Updated dependencies [fe4f109]
  - @ai-sdk/ui-utils@1.0.0-canary.7

## 1.0.0-canary.6

### Patch Changes

- Updated dependencies [70f28f6]
  - @ai-sdk/ui-utils@1.0.0-canary.6

## 1.0.0-canary.5

### Major Changes

- d3ae4f6: chore (ui/react): remove useObject setInput helper

### Patch Changes

- Updated dependencies
  - @ai-sdk/ui-utils@1.0.0-canary.5
  - @ai-sdk/provider-utils@2.0.0-canary.3

## 1.0.0-canary.4

### Major Changes

- ca3e586: chore (ui): remove experimental_useAssistant export

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0-canary.2
  - @ai-sdk/ui-utils@1.0.0-canary.4

## 1.0.0-canary.3

### Major Changes

- 68d30e9: chore (ui/react): remove experimental_addToolResult

### Patch Changes

- Updated dependencies [b1da952]
  - @ai-sdk/provider-utils@2.0.0-canary.1
  - @ai-sdk/ui-utils@1.0.0-canary.3

## 1.0.0-canary.2

### Major Changes

- e117b54: chore (ui): remove deprecated useChat roundtrip options
- 7814c4b: chore (ui): remove streamMode setting from useChat & useCompletion

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@2.0.0-canary.0
  - @ai-sdk/ui-utils@1.0.0-canary.2

## 1.0.0-canary.1

### Major Changes

- 8bf5756: chore: remove legacy function/tool calling

### Patch Changes

- Updated dependencies [8bf5756]
  - @ai-sdk/ui-utils@1.0.0-canary.1

## 1.0.0-canary.0

### Major Changes

- 84edae5: chore (release): bump ui package versions for 4.0 release

### Patch Changes

- Updated dependencies [7e89ccb]
  - @ai-sdk/ui-utils@1.0.0-canary.0

## 0.0.70

### Patch Changes

- 2dfb93e: feat (ui/react): introduce experimental_throttle in useChat, useCompletion

## 0.0.69

### Patch Changes

- Updated dependencies [a85c965]
  - @ai-sdk/ui-utils@0.0.50

## 0.0.68

### Patch Changes

- 8301e41: fix (ai/react): update React peer dependency version to allow rc releases.

## 0.0.67

### Patch Changes

- Updated dependencies [3bf8da0]
  - @ai-sdk/ui-utils@0.0.49

## 0.0.66

### Patch Changes

- aa98cdb: chore: more flexible dependency versioning
- Updated dependencies
  - @ai-sdk/provider-utils@1.0.22
  - @ai-sdk/ui-utils@0.0.48

## 0.0.65

### Patch Changes

- @ai-sdk/provider-utils@1.0.21
- @ai-sdk/ui-utils@0.0.47

## 0.0.64

### Patch Changes

- 98a3b08: fix (ui/react): fix callback dependency

## 0.0.63

### Patch Changes

- caedcda: feat (ai/ui): add setData helper to useChat

## 0.0.62

### Patch Changes

- @ai-sdk/provider-utils@1.0.20
- @ai-sdk/ui-utils@0.0.46

## 0.0.61

### Patch Changes

- Updated dependencies [cd77c5d]
  - @ai-sdk/ui-utils@0.0.45

## 0.0.60

### Patch Changes

- 7e7104f: feat (ai/react): add headers option to useObject

## 0.0.59

### Patch Changes

- Updated dependencies [273f696]
  - @ai-sdk/provider-utils@1.0.19
  - @ai-sdk/ui-utils@0.0.44

## 0.0.58

### Patch Changes

- 54862e4: fix (react): restore sending annotations with during submission
- Updated dependencies [1f590ef]
  - @ai-sdk/ui-utils@0.0.43

## 0.0.57

### Patch Changes

- Updated dependencies [14210d5]
  - @ai-sdk/ui-utils@0.0.42

## 0.0.56

### Patch Changes

- a0403d6: feat (react): support sending attachments using append

## 0.0.55

### Patch Changes

- Updated dependencies [03313cd]
  - @ai-sdk/provider-utils@1.0.18
  - @ai-sdk/ui-utils@0.0.41

## 0.0.54

### Patch Changes

- 4ab883f: fix (ai/react): useObject error handling

## 0.0.53

### Patch Changes

- Updated dependencies [aa2dc58]
  - @ai-sdk/ui-utils@0.0.40

## 0.0.52

### Patch Changes

- @ai-sdk/provider-utils@1.0.17
- @ai-sdk/ui-utils@0.0.39

## 0.0.51

### Patch Changes

- Updated dependencies [d151349]
  - @ai-sdk/ui-utils@0.0.38

## 0.0.50

### Patch Changes

- Updated dependencies [09f895f]
  - @ai-sdk/provider-utils@1.0.16
  - @ai-sdk/ui-utils@0.0.37

## 0.0.49

### Patch Changes

- Updated dependencies [b5a82b7]
  - @ai-sdk/ui-utils@0.0.36

## 0.0.48

### Patch Changes

- Updated dependencies [d67fa9c]
  - @ai-sdk/provider-utils@1.0.15
  - @ai-sdk/ui-utils@0.0.35

## 0.0.47

### Patch Changes

- @ai-sdk/provider-utils@1.0.14
- @ai-sdk/ui-utils@0.0.34

## 0.0.46

### Patch Changes

- b6c1dee: fix (ui/react): allow sending empty messages with attachments

## 0.0.45

### Patch Changes

- @ai-sdk/provider-utils@1.0.13
- @ai-sdk/ui-utils@0.0.33

## 0.0.44

### Patch Changes

- Updated dependencies [dd712ac]
  - @ai-sdk/provider-utils@1.0.12
  - @ai-sdk/ui-utils@0.0.32

## 0.0.43

### Patch Changes

- @ai-sdk/provider-utils@1.0.11
- @ai-sdk/ui-utils@0.0.31

## 0.0.42

### Patch Changes

- e9c891d: feat (ai/react): useObject supports non-Zod schemas
- Updated dependencies
  - @ai-sdk/ui-utils@0.0.30
  - @ai-sdk/provider-utils@1.0.10

## 0.0.41

### Patch Changes

- e5b58f3: fix (ai/ui): forward streaming errors in useChat
- Updated dependencies [e5b58f3]
  - @ai-sdk/ui-utils@0.0.29

## 0.0.40

### Patch Changes

- @ai-sdk/provider-utils@1.0.9
- @ai-sdk/ui-utils@0.0.28

## 0.0.39

### Patch Changes

- @ai-sdk/provider-utils@1.0.8
- @ai-sdk/ui-utils@0.0.27

## 0.0.38

### Patch Changes

- @ai-sdk/provider-utils@1.0.7
- @ai-sdk/ui-utils@0.0.26

## 0.0.37

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.6
  - @ai-sdk/ui-utils@0.0.25

## 0.0.36

### Patch Changes

- 5be25124: fix (ai/ui): useChat messages have stable ids with streamProtocol: "text"
- Updated dependencies [5be25124]
  - @ai-sdk/ui-utils@0.0.24

## 0.0.35

### Patch Changes

- a147d040: feat (ai/react): useObject clears object when loading new result

## 0.0.34

### Patch Changes

- b68fae4f: feat (ai/ui): add onFinish callback to useObject

## 0.0.33

### Patch Changes

- Updated dependencies [fea7b604]
  - @ai-sdk/ui-utils@0.0.23

## 0.0.32

### Patch Changes

- Updated dependencies [1d93d716]
  - @ai-sdk/ui-utils@0.0.22

## 0.0.31

### Patch Changes

- c450fcf7: feat (ui): invoke useChat onFinish with finishReason and tokens
- e4a1719f: chore (ai/ui): rename streamMode to streamProtocol
- Updated dependencies
  - @ai-sdk/ui-utils@0.0.21

## 0.0.30

### Patch Changes

- b2bee4c5: fix (ai/ui): send data, body, headers in useChat().reload

## 0.0.29

### Patch Changes

- Updated dependencies [a8d1c9e9]
  - @ai-sdk/provider-utils@1.0.5
  - @ai-sdk/ui-utils@0.0.20

## 0.0.28

### Patch Changes

- Updated dependencies [4f88248f]
  - @ai-sdk/provider-utils@1.0.4
  - @ai-sdk/ui-utils@0.0.19

## 0.0.27

### Patch Changes

- @ai-sdk/provider-utils@1.0.3
- @ai-sdk/ui-utils@0.0.18

## 0.0.26

### Patch Changes

- f63829fe: feat (ai/ui): add allowEmptySubmit flag to handleSubmit
- 4b2c09d9: feat (ai/ui): add mutator function support to useChat / setMessages
- Updated dependencies [f63829fe]
  - @ai-sdk/ui-utils@0.0.17

## 0.0.25

### Patch Changes

- 5b7b3bbe: fix (ai/ui): tool call streaming
- Updated dependencies [5b7b3bbe]
  - @ai-sdk/ui-utils@0.0.16

## 0.0.24

### Patch Changes

- 19c3d50f: fix (ai/ui): add missing createdAt

## 0.0.23

### Patch Changes

- Updated dependencies [1f67fe49]
  - @ai-sdk/ui-utils@0.0.15

## 0.0.22

### Patch Changes

- 99ddbb74: feat (ai/react): add experimental support for managing attachments to useChat
- Updated dependencies [99ddbb74]
  - @ai-sdk/ui-utils@0.0.14

## 0.0.21

### Patch Changes

- a6cb2c8b: feat (ai/ui): add keepLastMessageOnError option to useChat
- Updated dependencies [a6cb2c8b]
  - @ai-sdk/ui-utils@0.0.13

## 0.0.20

### Patch Changes

- 56bbc2a7: feat (ai/ui): set body and headers directly on options for handleSubmit and append
- Updated dependencies [56bbc2a7]
  - @ai-sdk/ui-utils@0.0.12

## 0.0.19

### Patch Changes

- @ai-sdk/provider-utils@1.0.2
- @ai-sdk/ui-utils@0.0.11

## 0.0.18

### Patch Changes

- 70d18003: add setThreadId helper to switch between threads for useAssistant

## 0.0.17

### Patch Changes

- 6a11cfaa: feat (ai/ui): add onError handler to useObject
- 3db90c3d: allow empty handleSubmit submissions for useChat
- Updated dependencies [d481729f]
  - @ai-sdk/provider-utils@1.0.1
  - @ai-sdk/ui-utils@0.0.10

## 0.0.16

### Patch Changes

- 3f756a6b: fix (ai/react): include fetch parameter as part of useChat

## 0.0.15

### Patch Changes

- 6c99581e: fix (ai/react): stop() on useObject does not throw error and clears isLoading

## 0.0.14

### Patch Changes

- 9b50003d: fix (ai/react): useObject stop & isLoading reset at end of stream
- 1894f811: feat (ai/ui): allow JSONValue as data in useChat handleSubmit
- Updated dependencies [1894f811]
  - @ai-sdk/ui-utils@0.0.9

## 0.0.13

### Patch Changes

- d3100b9c: feat (ai/ui): support custom fetch function in useChat, useCompletion, useAssistant, useObject
- Updated dependencies [d3100b9c]
  - @ai-sdk/ui-utils@0.0.8

## 0.0.12

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@1.0.0
  - @ai-sdk/ui-utils@0.0.7

## 0.0.11

### Patch Changes

- 827ef450: feat (ai/ui): improve error handling in useAssistant

## 0.0.10

### Patch Changes

- 5b04204b: chore (ai/react): rename useChat setInput to submit
- 8f482903: feat (ai/react): add stop() helper to useObject

## 0.0.9

### Patch Changes

- 321a7d0e: feat (ai/react): add isLoading to useObject

## 0.0.8

### Patch Changes

- 54bf4083: feat (ai/react): control request body in useChat
- Updated dependencies [54bf4083]
  - @ai-sdk/ui-utils@0.0.6

## 0.0.7

### Patch Changes

- d42b8907: feat (ui): make event in handleSubmit optional

## 0.0.6

### Patch Changes

- 3cb103bc: fix (ai/react): prevent infinite tool call loop

## 0.0.5

### Patch Changes

- Updated dependencies [02f6a088]
  - @ai-sdk/provider-utils@0.0.16
  - @ai-sdk/ui-utils@0.0.5

## 0.0.4

### Patch Changes

- 008725ec: feat (@ai-sdk/react): add experimental_useObject to @ai-sdk/react
- Updated dependencies [008725ec]
  - @ai-sdk/ui-utils@0.0.4

## 0.0.3

### Patch Changes

- Updated dependencies
  - @ai-sdk/provider-utils@0.0.15
  - @ai-sdk/ui-utils@0.0.3

## 0.0.2

### Patch Changes

- Updated dependencies [7910ae84]
  - @ai-sdk/provider-utils@0.0.14
  - @ai-sdk/ui-utils@0.0.2

## 0.0.1

### Patch Changes

- 85f209a4: chore: extracted ui library support into separate modules
- Updated dependencies [85f209a4]
  - @ai-sdk/ui-utils@0.0.1
