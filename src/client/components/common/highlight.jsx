/**
 * highlight keyword in text
 * single keyword only
 */

import './highlight.styl'

export default (text, keyword) => {
  const str = text == null ? '' : String(text)
  if (!keyword || !str.includes(keyword)) {
    return text == null ? '' : text
  }
  const arr = str.split(keyword)
  const len = arr.length
  return arr.reduce((prev, t, i) => {
    return [
      ...prev,
      t,
      i === len - 1
        ? null
        : <span className='highlight'>{keyword}</span>
    ]
  }, [])
}
