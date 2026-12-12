# DesignCraft 0.22.0 Automation Notes

Verified behaviors from `designcraft-cli.exe` (0.22.0):

1. **UTF-8 Byte Offsets**: `text.select {"story": ..., "anchor": byte_start, "focus": byte_end}` uses **UTF-8 byte offsets**, NOT Python character indices! Always compute offsets via `len(s.encode("utf-8"))`.
2. **`$last` / `$N` Interpolation**: `frame.create` returns `{"id": ..., "story": ...}`. Use `$last.story` or `$N.id` in subsequent commands inside a `.dcscript` or `batch` call. Note that styling commands (`type.alignCenter`, `style.paragraph.apply`) return `null`, so `$last` is overwritten by `null` — save explicit step indices when referencing an earlier `frame.create` across multiple commands!
3. **`text.selectStory`**: Takes `{"frame": frame_id}` (NOT `story`).
4. **Parent Page Elements**: Pass `"spread": {"kind": "parent", "index": 0}` to `frame.create` or `line.create` to place footers/headers on `A-Parent`. Use `"\ue000"` for Current Page Number.
5. **Paragraph Borders & Shading**: `style.paragraph.create` accepts `borderOn`, `borderWeights`, `borderColor`, `borderOffsets`, `borderCorners`, `shadingOn`, `shadingColor`, `shadingTint`, `shadingOffsets`.
6. **GREP Styles**: `grepStyles: [{"style": "TimesNum", "pattern": "[A-Za-z0-9.,;:()/%!@#&*-_=+*^#$×÷\\[\\]]+"}]` automatically styles Latin/digits/math symbols in `Times New Roman` inside Tamil paragraphs.
7. **Font Style Names**: `TAU-Paalai` resolves cleanly with `"fontStyle": "Regular"` (or `"Unicode"`). `TAU-Marutham Bold` and `TAU-Urai Bold` resolve cleanly with `"fontStyle": "Unicode"`.
8. **MCP Multi-Root**: Start `designcraft-cli mcp` with `--automation-read-root` and `--automation-write-root` for `C:\`, `D:\`, and `E:\` so MCP tools can access target folders across all drives.
