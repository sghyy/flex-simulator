# Generic hand meshes

The left and right meshes are unmodified copies of the [WebXR Input Profiles generic hand assets](https://github.com/immersive-web/webxr-input-profiles/tree/main/packages/assets/profiles/generic-hand), retrieved on 2026-12-14 from the main branch. [MIT license](LICENSE.md), copyright © 2019 Amazon. The distribution includes the notice in `licenses/WebXR-generic-hand-MIT.txt`.

| File | SHA-256 |
| --- | --- |
| [left.glb](https://raw.githubusercontent.com/immersive-web/webxr-input-profiles/main/packages/assets/profiles/generic-hand/left.glb) | `bc67783144944ea1cda54d9247885825ea5fb9d4651469fe7d00be517a5c2b87` |
| [right.glb](https://raw.githubusercontent.com/immersive-web/webxr-input-profiles/main/packages/assets/profiles/generic-hand/right.glb) | `291790c14f7f88a7f9bd35330c47392ed8e8d395ae6728f4bb7089f1bc1f2b96` |

At runtime [handRig.ts](../handRig.ts) links each finger's joints to the wrist, preserves the bind pose and adds glove material, cuffs and sleeves. [operatorHands.ts](../operatorHands.ts) controls gestures and touchscreen contact.
