import React from 'react'
import classNames from "classnames"
import Icon from "../Icon";
import LineIcon from "../LineIcon";
import { tipProps } from "../Tip";

const stopPropagation = (fn, ...args) => e => {
  e.stopPropagation()
  fn(e, ...args)
}

// Camera currently being looked through
const getActiveIcon = (props) => {
  return (
      (props.type === 'camera' && props.activeCamera === props.id)
          ? <span className='scene-item__live' {...tipProps('Live camera', 'The shot view and Save to Board look through this camera. Click another camera to switch.', null, 'live', 'right')}>LIVE</span>
          : null
  )
}

// fork: LIVE and focal length share one chip, so the camera name keeps its room (pin sits in the left gutter)
const getCameraBadges = (props) => {
  if (props.type !== 'camera') return null
  const live = getActiveIcon(props)
  const lens = props.lensMm ? <span className='scene-item__lens'>{props.lensMm} mm</span> : null
  if (live && lens) return <span className='scene-item__badges'>{live}{lens}</span>
  return live || lens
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


// fork: name as a text field while renaming (double-click or context menu). Enter/blur = keep, Esc = cancel.
const RenameField = ({ name, onDone }) => {
  const done = React.useRef(false)
  const finish = value => { if (done.current) return; done.current = true; onDone(value) }
  return (
    <input
        className='scene-item__rename'
        type='text'
        autoFocus
        defaultValue={name}
        spellCheck={false}
        onFocus={e => e.currentTarget.select()}
        onClick={e => e.stopPropagation()}
        onDoubleClick={e => e.stopPropagation()}
        onKeyDown={e => {
          e.stopPropagation()
          if (e.key === 'Enter') { e.preventDefault(); finish(e.currentTarget.value) }
          else if (e.key === 'Escape') { e.preventDefault(); finish(null) }
        }}
        onBlur={e => finish(e.currentTarget.value)}
    />
  )
}

const Item = React.memo((props) => {
  const className = classNames({
    'element': true,
    'scene-item': true,
    'selected': props.selected,
    'scene-item--child': !!props.group
  })

  // Type icon (line icons, same set as the add bar); cameras show their focal length on the right
  return (
      <div
          className={className}
          data-type={props.type}
          onClick={(e) => props.onSelectItem(e, props)}
          onContextMenu={(e) => props.onContextMenu && props.onContextMenu(e, props)}
      >
        {props.pinned ? <span className='scene-item__pin' title='Pinned to the top (P)'><LineIcon name='pin'/></span> : null}
        <a
            className='title'
        >
          <span className='type'><LineIcon name={props.type}/></span>
          {props.renaming
            ? <RenameField name={props.name || props.displayName || ''} onDone={value => props.onRenameDone(props, value)}/>
            : <span className='id'
                title={props.locked ? undefined : 'Double-click to rename'}
                onDoubleClick={e => { e.stopPropagation(); props.onStartRename && props.onStartRename(props) }}>{ props.name || props.displayName}</span>}
          {getCameraBadges(props)}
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
