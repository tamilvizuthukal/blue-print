import json, zipfile
z = zipfile.ZipFile(r"D:\DesignCraft-QP\.tmp\std10_at_a.designcraft")
doc = json.loads(z.read("document.json"))
for sid in ["4", "5", "6", "7", "9", "10", "11", "3"]:
    st = doc["stories"][sid]
    print(f"\n--- Story {sid} (len={len(st.get('text',''))}) ---")
    print("TEXT:", repr(st.get("text", "")[:400]))
    print("PARAS:", json.dumps(st.get("paras", [])[:10], ensure_ascii=False))
    print("CHARS:", json.dumps(st.get("chars", [])[:12], ensure_ascii=False))
