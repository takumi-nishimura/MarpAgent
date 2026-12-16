# Vault の Marp スライドを構造化抽出する

```sh
node bin/marpx-extract.js --vault /path/to/Vault /path/to/Vault/talk/slide.md
```

相対パスはコマンドの作業ディレクトリを基準に解決する．抽出結果は JSON 1件として標準出力に返る．失敗時は標準エラー出力と非ゼロの終了コードで通知する．Vault 内に解決される通常の `.md` ファイルを指定し，先頭の YAML に `marp: true` を設定する．

## JSON の構造

| フィールド | 内容 |
| --- | --- |
| `schemaVersion` | スキーマのバージョン．現在は `1`． |
| `source` | Vault ルートからソースへの相対パス．区切りは `/`． |
| `metadata` | Vault 入力処理が返すメタデータ． |
| `slides` | 非表示・空のスライドを含むソース順の配列． |
| `internalNotes` | Vault 入力処理が抽出した内部ノート． |
| `assets` | Vault 入力処理が解決したローカルアセットの配列．各要素の `source` は実ファイルの絶対パス，`target` は準備済み Markdown 上の参照先． |
| `assetReferences` | 準備済み Markdown にあるメディア参照ごとの `reference`，`line`，`slide`．フロントマターから参照した場合の `slide` は `null`． |

各スライドの `slide` はソース順，`renderedSlide` は表示順，`page` は表示ページ番号．`sectionId` は Marp が付けるセクション ID，`hidden` は非表示状態を表す．非表示の場合，`renderedSlide`，`sectionId`，`page` は `null`．ページ番号の省略や同一番号の継続にも Marp の指定が適用される．`line` と `endLine` は元の Markdown の行番号で，始点・終点を含む．行番号と順序は 1 始まり．

`heading` は最初の Markdown 見出しのテキストで，なければ `null`．`text` はソース由来の本文テキストで，見出し，コード，数式・図式のソースを含む．CSS が制御する表示状態や自動生成された目次・ヘッダー・フッターは評価対象外．`speakerNotes` には Marp が発表者ノートとして扱うコメントの `line` と `text` が入る．画像や動画等の参照はアセットのフィールドから取得できる．

このコマンドはローカル検索用で，非表示スライド，発表者ノート，内部ノートを含む．標準出力の保存先や共有先もこの情報を扱える範囲に限定する．MarpAgent に付属する固定設定で Markdown を解析する．Vault 内の設定の実行，ブラウザーの起動，リモート参照の取得，レンダリング結果のファイル生成は行わない．
