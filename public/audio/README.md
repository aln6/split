# SPLIT Audio Assets

Drop MP3 files into the folders below using the **exact filenames** listed.
No source code changes are needed when adding or replacing files—just refresh the browser.
Any missing MP3 file automatically falls back to SPLIT's built-in procedural Web Audio synthesis.

## Recommended Format
- **Format**: MP3 (`.mp3`)
- **Sample Rate**: `44.1 kHz`
- **Bitrate**: `192 kbps` (or `128–192 kbps` CBR/VBR)
- **Peak Level**: Normalized to `-1 dBFS` to `-3 dBFS`

---

## Folder & File Reference

### `public/audio/music/`
| Filename | Playback | Purpose |
| :--- | :--- | :--- |
| `menu.mp3` | Loop | Warm nostalgic background music for Main Menu, Mode, How to Play & Settings |
| `gameplay.mp3` | Loop | Restrained background music during active gameplay (automatically crossfades from `menu.mp3`) |
| `victory.mp3` | Play once | Cue played when the player wins a match |
| `defeat.mp3` | Play once | Cue played when the player loses a match |

### `public/audio/ambience/`
| Filename | Playback | Purpose |
| :--- | :--- | :--- |
| `classroom.mp3` | Loop | Base indoor Kerala classroom room tone |
| `classroom-chatter.mp3` | Loop | Distant indistinct student chatter from corridor/playground |
| `ceiling-fan.mp3` | Loop (Spatial) | Continuous subtle overhead ceiling fan hum |
| `birds.mp3` | Loop (Spatial) | Tropical birds outside the classroom windows |
| `wind.mp3` | Loop (Spatial) | Gentle breeze & coconut leaf rustle through the windows |
| `school-bell.mp3` | Play once (Spatial) | Occasional distant traditional school bell |

### `public/audio/sfx/`
| Filename | Playback | Purpose |
| :--- | :--- | :--- |
| `attack.mp3` | Play once (Spatial) | Skin-to-skin finger tap at physical attack contact |
| `split.mp3` | Play once (Spatial) | Two-palm contact sound during an equal SPLIT |
| `select.mp3` | Play once (Spatial) | Subtle hand/sleeve selection sound |
| `button-click.mp3` | Play once | Tactile UI button/toggle feedback |
| `hand-eliminated.mp3` | Play once (Spatial) | Subtle sound when a hand closes into a `0` fist |
| `invalid-move.mp3` | Play once | Quiet restrained feedback for an invalid action |
| `draw.mp3` | Play once | Cue played when a match ends in a draw |
| `sleeve-move.mp3` | Play once (Spatial) | Subtle fabric/sleeve movement on attack or split start |
| `desk-contact.mp3` | Play once (Spatial) | Subtle wooden desk settle sound when a hand returns |

---

## Default Volume Levels
- `masterVolume`: `0.85` (`85%`)
- `ambienceVolume`: `0.72` (`72%`)
- `sfxVolume`: `0.90` (`90%`)
- `musicVolume`: `0.55` (`55%`)

Default mix levels and per-channel gain multipliers (`CHANNEL_GAIN_BOOST`) are centralized in `src/audio/audioConfig.ts` (and user preferences are persisted in `localStorage` under `split-settings-v1`).
