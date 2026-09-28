/**
 * file/folder icon by ext or name
 */

import { getIconForFile, getIconForFolder } from 'electerm-icons'
// import Icon from '@ant-design/icons'

// names covered by the built-in rounded icon set (src/client/entry/rounded-icons)
const ROUNDED_ICON_NAMES = new Set([
  'default_file.svg',
  'default_folder.svg',
  'default_folder_opened.svg',
  'default_root_folder.svg',
  'default_root_folder_opened.svg',
  'file_type_c.svg',
  'file_type_cmake.svg',
  'file_type_cpp.svg',
  'file_type_csharp.svg',
  'file_type_css.svg',
  'file_type_docker.svg',
  'file_type_excel.svg',
  'file_type_git.svg',
  'file_type_go.svg',
  'file_type_html.svg',
  'file_type_ini.svg',
  'file_type_java.svg',
  'file_type_js.svg',
  'file_type_json.svg',
  'file_type_kotlin.svg',
  'file_type_license.svg',
  'file_type_log.svg',
  'file_type_markdown.svg',
  'file_type_package.svg',
  'file_type_pdf.svg',
  'file_type_php.svg',
  'file_type_powershell.svg',
  'file_type_python.svg',
  'file_type_ruby.svg',
  'file_type_rust.svg',
  'file_type_shell.svg',
  'file_type_sql.svg',
  'file_type_svg.svg',
  'file_type_swift.svg',
  'file_type_toml.svg',
  'file_type_typescript.svg',
  'file_type_xml.svg',
  'file_type_yaml.svg',
  'file_type_zip.svg'
])

export default function FileIcon ({ file, ...extra }) {
  const { extIconPath, roundedIconPath } = window.pre
  const name = file.isDirectory
    ? getIconForFolder(file.name)
    : getIconForFile(file.name)
  const src = ROUNDED_ICON_NAMES.has(name)
    ? roundedIconPath + name
    : extIconPath + name
  // const svg = <img src={iconPath + name} alt='' />
  return (
    <img
      src={src}
      height={16}
      alt=''
      {...extra}
    />
  )
}
