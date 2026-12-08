# norakurokun-tool

Discord Bot「ノラクロくん」の公開文書。Bot本体のソースコードは含まない。

- [利用規約](https://tanku3080.github.io/norakurokun-tool/terms.html)
- [プライバシーポリシー](https://tanku3080.github.io/norakurokun-tool/privacy.html)

GitHub Pages: Deploy from a branch / gh-pages / (root)。文書更新時は main の変更を gh-pages に反映する。

## AI音源抽出（開発版）

https://tanku3080.github.io/norakurokun-tool/separator/

ブラウザ内のDemucs ONNX処理、MP3出力。モデルと独立モジュールは外部CDNから読み込む。音源は送信しない。PC Chrome/Edgeでの実モデル推論はリリース前に確認すること。

カラオケ素材生成: Demucsで分離したボーカルは中間データ。Whisper tinyで歌詞のフレーズ開始・終了時刻を推定し、YINで音程を推定する。出力は accompaniment.mp3 / lyrics.json / melody.mid / chart.json。単語タイミングは未生成、歌詞精度は要確認。
