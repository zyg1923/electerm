#!/usr/bin/env python3
"""生成 SFTP 预览测试样例到 F:\\wrap\\temp\\20261128\\ele"""

from __future__ import annotations

import math
import struct
import wave
import zipfile
from io import BytesIO
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

OUT = Path(r"F:\wrap\temp\20261128\ele")


def write(name: str, data: bytes | str, encoding: str = "utf-8") -> None:
    p = OUT / name
    p.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(data, str):
        p.write_text(data, encoding=encoding, newline="\n")
    else:
        p.write_bytes(data)
    print("ok", p.name, p.stat().st_size)


def make_tone_wav(path: Path, seconds: float = 4.0, freq: float = 440.0) -> None:
    rate = 22050
    n = int(rate * seconds)
    with wave.open(str(path), "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        frames = bytearray()
        for i in range(n):
            t = i / rate
            # 振幅包络，方便看波形起伏
            env = 0.35 + 0.65 * abs(math.sin(2 * math.pi * t / 1.2))
            val = int(32767 * env * math.sin(2 * math.pi * freq * t))
            frames += struct.pack("<h", val)
        w.writeframes(frames)


def make_png(name: str, color: tuple[int, int, int], label: str) -> None:
    img = Image.new("RGB", (320, 200), color)
    d = ImageDraw.Draw(img)
    d.rectangle([12, 12, 308, 188], outline=(255, 255, 255), width=3)
    d.text((24, 88), label, fill=(255, 255, 255))
    buf = BytesIO()
    fmt = "JPEG" if name.lower().endswith((".jpg", ".jpeg")) else "PNG"
    if name.lower().endswith(".bmp"):
        fmt = "BMP"
    if name.lower().endswith(".webp"):
        fmt = "WEBP"
    if name.lower().endswith(".gif"):
        fmt = "GIF"
    img.save(buf, format=fmt)
    write(name, buf.getvalue())


def make_ico() -> None:
    img = Image.new("RGBA", (32, 32), (22, 119, 255, 255))
    d = ImageDraw.Draw(img)
    d.ellipse([4, 4, 28, 28], fill=(255, 255, 255, 255))
    buf = BytesIO()
    img.save(buf, format="ICO")
    write("sample.ico", buf.getvalue())


def make_docx(path: Path) -> None:
    # 最小可打开的 docx（OOXML zip）
    content_types = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>"""
    rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>"""
    document = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p><w:r><w:t>Electerm preview sample DOCX — 你好 Word</w:t></w:r></w:p>
  </w:body>
</w:document>"""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("word/document.xml", document)


def make_xlsx(path: Path) -> None:
    content_types = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
</Types>"""
    rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""
    workbook = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets>
</workbook>"""
    wb_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
</Relationships>"""
    sheet = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <sheetData>
    <row r="1"><c r="A1" t="inlineStr"><is><t>Electerm preview sample XLSX</t></is></c></row>
    <row r="2"><c r="A2"><v>42</v></c></row>
  </sheetData>
</worksheet>"""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("xl/workbook.xml", workbook)
        z.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        z.writestr("xl/worksheets/sheet1.xml", sheet)


def make_pptx(path: Path) -> None:
    content_types = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slides/slide1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>
</Types>"""
    rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
</Relationships>"""
    presentation = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
</p:presentation>"""
    pres_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
</Relationships>"""
    slide = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
  <p:cSld><p:spTree>
    <p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr>
    <p:grpSpPr/>
    <p:sp>
      <p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
      <p:spPr/>
      <p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:t>Electerm preview sample PPTX</a:t></a:r></a:p></p:txBody>
    </p:sp>
  </p:spTree></p:cSld>
</p:sld>"""
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("[Content_Types].xml", content_types)
        z.writestr("_rels/.rels", rels)
        z.writestr("ppt/presentation.xml", presentation)
        z.writestr("ppt/_rels/presentation.xml.rels", pres_rels)
        z.writestr("ppt/slides/slide1.xml", slide)


def try_make_mp3_mp4() -> None:
    """无 ffmpeg 时：写说明；若系统有 ffmpeg 则生成真媒体。"""
    import shutil
    import subprocess

    wav = OUT / "sample-tone.wav"
    make_tone_wav(wav, seconds=6.0, freq=523.25)
    write("README-media.txt", "sample-tone.wav 已生成。若本机有 ffmpeg，会再生成 sample.mp3 / sample.mp4。\n")

    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        # 写入极小占位说明文件，避免用户找不到
        write(
            "NEED-FFMPEG-for-mp3-mp4.txt",
            "本机未检测到 ffmpeg，无法在此脚本内合成标准 mp3/mp4。\n"
            "预览器仍支持 wav/mp3/mp4（浏览器可解码的）。\n"
            "请安装 ffmpeg 后重新运行本脚本，或自行拷贝任意 mp3/mp4 到本目录测试。\n",
        )
        return

    mp3 = OUT / "sample.mp3"
    mp4 = OUT / "sample.mp4"
    subprocess.run(
        [ffmpeg, "-y", "-i", str(wav), "-codec:a", "libmp3lame", "-q:a", "4", str(mp3)],
        check=False,
        capture_output=True,
    )
    # 纯色视频 + 音频
    subprocess.run(
        [
            ffmpeg, "-y",
            "-f", "lavfi", "-i", "color=c=0x1677ff:s=640x360:d=8",
            "-i", str(wav),
            "-shortest",
            "-c:v", "libx264", "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            str(mp4),
        ],
        check=False,
        capture_output=True,
    )
    if mp3.exists():
        print("ok", mp3.name, mp3.stat().st_size)
    if mp4.exists():
        print("ok", mp4.name, mp4.stat().st_size)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)

    write("sample.txt", "纯文本预览测试\nHello Electerm preview\n第二行\n")
    write(
        "sample.md",
        """# Markdown 预览

这是 **粗体** 和 *斜体*，以及 `inline code`。

- 列表 A
- 列表 B

```js
console.log('hello markdown')
```

> 引用块

[链接](https://github.com/electerm/electerm)
""",
    )
    write(
        "sample.html",
        """<!doctype html>
<html><head><meta charset="utf-8"><title>HTML Preview</title>
<style>body{font-family:sans-serif;background:#1f1f1f;color:#eee;padding:16px}
.box{padding:12px;border:1px solid #1677ff;border-radius:8px}</style>
</head><body>
<h1>HTML 预览测试</h1>
<p class="box">沙箱 iframe 渲染。脚本应被禁用。</p>
<button onclick="alert('should be blocked')">点我</button>
</body></html>
""",
    )
    write("sample.json", '{\n  "name": "electerm-preview",\n  "ok": true,\n  "n": 42\n}\n')
    write("sample.yml", "name: electerm\nfeatures:\n  - preview\n  - sftp\nenabled: true\n")
    write("sample.yaml", "service: demo\nport: 8080\n")
    write("sample.toml", '[app]\nname = "electerm"\nversion = "1.0"\n')
    write("sample.ini", "[section]\nkey=value\nenabled=1\n")
    write("sample.conf", "worker_processes 1;\nevents { worker_connections 1024; }\n")
    write("sample.env", "NODE_ENV=development\nPORT=3000\n")
    write("sample.log", "2026-11-28 02:00:00 INFO boot\n2026-11-28 02:00:01 WARN slow\n2026-11-28 02:00:02 ERROR boom\n")
    write("sample.csv", "id,name,score\n1,alice,90\n2,bob,88\n")
    write("sample.tsv", "id\tname\n1\talice\n2\tbob\n")
    write("sample.xml", '<?xml version="1.0"?>\n<root><item id="1">hello</item></root>\n')
    write("sample.js", "export function hello () {\n  return 'js preview'\n}\n")
    write("sample.ts", "export const n: number = 1\nexport type X = { a: string }\n")
    write("sample.jsx", "export default function App () {\n  return <div>jsx</div>\n}\n")
    write("sample.tsx", "export default function App (): JSX.Element {\n  return <div>tsx</div>\n}\n")
    write("sample.css", ".box { color: #1677ff; padding: 8px; }\n")
    write("sample.py", "def hello():\n    return 'python preview'\n\nif __name__ == '__main__':\n    print(hello())\n")
    write("sample.go", "package main\n\nimport \"fmt\"\n\nfunc main() {\n  fmt.Println(\"go preview\")\n}\n")
    write("sample.rs", "fn main() {\n  println!(\"rust preview\");\n}\n")
    write("sample.java", "public class Sample {\n  public static void main(String[] args) {\n    System.out.println(\"java\");\n  }\n}\n")
    write("sample.sh", "#!/usr/bin/env bash\necho \"shell preview\"\n")
    write("sample.ps1", "Write-Host 'powershell preview'\n")
    write("sample.sql", "SELECT id, name FROM users WHERE active = 1;\n")
    write("sample.vue", "<template><div>{{ msg }}</div></template>\n<script>export default { data:()=>({msg:'vue'}) }</script>\n")
    write(".gitignore", "node_modules/\ndist/\n*.log\n")
    write("Dockerfile", "FROM node:20-alpine\nWORKDIR /app\nCOPY . .\nCMD [\"node\", \"index.js\"]\n")
    write(
        "sample.svg",
        """<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">
  <rect width="100%" height="100%" fill="#111"/>
  <circle cx="160" cy="100" r="60" fill="#1677ff"/>
  <text x="160" y="108" text-anchor="middle" fill="#fff" font-size="18">SVG</text>
</svg>
""",
    )

    make_png("sample.png", (22, 119, 255), "PNG preview")
    make_png("sample.jpg", (250, 140, 22), "JPG preview")
    make_png("sample.webp", (82, 196, 26), "WEBP preview")
    make_png("sample.gif", (114, 46, 209), "GIF preview")
    make_png("sample.bmp", (235, 47, 150), "BMP preview")
    make_ico()

    make_docx(OUT / "sample.docx")
    print("ok sample.docx", (OUT / "sample.docx").stat().st_size)
    make_xlsx(OUT / "sample.xlsx")
    print("ok sample.xlsx", (OUT / "sample.xlsx").stat().st_size)
    make_pptx(OUT / "sample.pptx")
    print("ok sample.pptx", (OUT / "sample.pptx").stat().st_size)
    write("sample.pdf", "%PDF-1.1\n%\xe2\xe3\xcf\xd3\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n")

    try_make_mp3_mp4()

    # 再写一份 wav 副本命名为便于点
    if (OUT / "sample-tone.wav").exists():
        (OUT / "sample.wav").write_bytes((OUT / "sample-tone.wav").read_bytes())
        print("ok sample.wav")

    write(
        "00-INDEX.txt",
        "本目录为 Electerm 预览测试样例。\n"
        "文本/代码/markdown/html/图片：应可预览。\n"
        "wav/mp3：音频播放器+波形。\n"
        "mp4：视频播放器+进度/±10s/倍速。\n"
        "docx/xlsx/pptx/pdf：无本地转换引擎时仅提示不可真预览（见应用内说明）。\n",
    )
    print("DONE ->", OUT)


if __name__ == "__main__":
    main()
