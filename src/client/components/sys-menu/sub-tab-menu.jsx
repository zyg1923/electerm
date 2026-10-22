import { PureComponent } from 'react'
import createTitle from '../../common/create-title'
import { refsStatic } from '../common/ref'

export default class TabsSubMenuChild extends PureComponent {
  handleClick = () => {
    window.store.changeActiveTabId(this.props.item.id)
    refsStatic.get('menu-btn')?.closeMenu?.()
  }

  render () {
    const { item } = this.props
    const title = createTitle(item)
    return (
      <div
        className='sub-context-menu-item'
        title={title}
        key={item.id}
        onClick={this.handleClick}
      >
        {title}
      </div>
    )
  }
}
