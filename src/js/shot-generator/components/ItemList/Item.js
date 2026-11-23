import React from 'react'
import classNames from "classnames"
import Icon from "../Icon";

const stopPropagation = (fn, ...args) => e => {
  e.stopPropagation()
  fn(e, ...args)
}

// Camera currently being looked through
const getActiveIcon = (props) => {
  return (
      (props.type === 'camera' && props.activeCamera === props.id)
          ? <span className='scene-item__live'>LIVE</span>
          : null
  )
}

const getLockIcon = (props) => {
  return (
      <a
          className={classNames({
            'lock': true,
            'hide-unless-hovered': !props.locked
          })}
          onClick={ stopPropagation((e) => props.onLockItem(e, props)) }
      >
        <Icon src={props.locked ? 'icon-item-lock' : 'icon-item-unlock'}/>
      </a>
  )
}

const getVisibilityIcon = (props) => {
  return (
      props.type === 'camera' ? null :
      <a
          className={classNames({
            'visibility': true,
            'hide-unless-hovered': props.visible
          })}
          onClick={ stopPropagation((e) =>props.onHideItem(e, props)) }
      >
        <Icon src={props.visible ? 'icon-item-visible' : 'icon-item-hidden'}/>
      </a>
  )
}

const getDeleteIcon = (props) => {
  return (
      <a
          className={'delete'}
          href='#'
          style={{
            opacity: !!props.allowDelete ? null : 0.1
          }}
          onClick={ stopPropagation((e) => props.allowDelete && props.onDeleteItem(e, props)) }
      >
        X
      </a>
  )
}


const Item = React.memo((props) => {
  const className = classNames({
    'element': true,
    'scene-item': true,
    'selected': props.selected,
    'scene-item--child': !!props.group
  })

  const typeLabels = {
    'camera': <Icon src='icon-item-camera'/>,
    'character': <Icon src='icon-item-character'/>,
    'object': <Icon src='icon-item-object'/>,
    'light': <Icon src='icon-item-light'/>,
    'volume': <Icon src='icon-item-volume'/>,
    'image': <Icon src='icon-item-image'/>,
    'arrow': <Icon src='icon-item-object'/>,
    'fx': <Icon src='icon-item-volume'/>
  }

  return (
      <div
          className={className}
          onClick={(e) => props.onSelectItem(e, props)}
      >
        <a
            className='title'
        >
          <span className='type'>{typeLabels[props.type]}</span>
          <span className='id'>{ props.name || props.displayName}</span>
          {getActiveIcon(props)}
        </a>
        <div className='row'>
          {getLockIcon(props)}
          {getVisibilityIcon(props)}
          {getDeleteIcon(props)}
        </div>
      </div>
  )
})


export default Item
