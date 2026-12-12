import json, zipfile
from pathlib import Path

files = [
    r"D:\DesignCraft-QP\.tmp\std10_at_a.designcraft",
    r"D:\DesignCraft-QP\.tmp\std10_bt_a.designcraft",
    r"D:\DesignCraft-QP\.tmp\std9_at_a.designcraft",
    r"D:\DesignCraft-QP\.tmp\std8_at_a.designcraft",
]

for fp in files:
    z = zipfile.ZipFile(fp)
    doc = json.loads(z.read("document.json"))
    print(f"\n==================== {Path(fp).name} ====================")
    s = doc["settings"]
    print(f"Page: {s['pageWidth']:.3f} x {s['pageHeight']:.3f} pt | facing={s['facingPages']} | units={s['horizontalUnits']}")
    for idx, pg in enumerate(doc["spreads"][0]["pages"]):
        print(f"Page {idx} margins={pg['margins']} cols={pg['columns']}")

    print("-- Character Styles --")
    for cs in doc["styles"]["character"]:
        if not cs["name"].startswith("["):
            print(" ", cs["name"], "->", json.dumps(cs.get("chars", {}), ensure_ascii=False))

    print("-- Paragraph Styles --")
    for ps in doc["styles"]["paragraph"]:
        if not ps["name"].startswith("["):
            p = ps.get("para", {})
            c = ps.get("chars", {})
            summary = {
                "font": c.get("fontFamily"),
                "style": c.get("fontStyle"),
                "size": c.get("size"),
                "leading": c.get("leading"),
                "align": p.get("align"),
                "leftIndent": p.get("leftIndent"),
                "rightIndent": p.get("rightIndent"),
                "firstLineIndent": p.get("firstLineIndent"),
                "spaceBefore": p.get("spaceBefore"),
                "spaceAfter": p.get("spaceAfter"),
                "tabs": p.get("tabs"),
                "grepStyles": p.get("grepStyles"),
                "listType": p.get("listType"),
                "bulletChar": p.get("bulletChar"),
            }
            print(" ", ps["name"], "->", json.dumps(summary, ensure_ascii=False))

    print("-- Parent Spreads --")
    for par in doc.get("parents", []):
        print(" Parent:", par.get("name"), "items:", len(par.get("items", [])))
        for it in par.get("items", []):
            anchors = [a["p"] for sub in it.get("path", {}).get("subpaths", []) for a in sub.get("anchors", [])]
            sid = it.get("storyId")
            stxt = doc["stories"].get(str(sid), {}).get("text", "") if sid else ""
            print(f"   id={it['id']} shape={it.get('shape')} story={sid} anchors={anchors} stroke={it.get('stroke',{}).get('weight')}:{it.get('stroke',{}).get('swatch')} text={repr(stxt[:60])}")

    print("-- Spread 0 Items (Header / Notes / Body) --")
    for it in doc["spreads"][0].get("items", []):
        anchors = [a["p"] for sub in it.get("path", {}).get("subpaths", []) for a in sub.get("anchors", [])]
        sid = it.get("storyId")
        stxt = doc["stories"].get(str(sid), {}).get("text", "") if sid else ""
        print(f"   id={it['id']} shape={it.get('shape')} story={sid} corners={it.get('corners')} stroke={it.get('stroke',{}).get('weight')}:{it.get('stroke',{}).get('swatch')} fill={it.get('fill',{}).get('swatch')} anchors={anchors[:4]} text={repr(stxt[:80])}")
