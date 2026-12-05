import React, {
  useMemo,
  useRef,
  useState,
  useContext,
  useEffect
} from 'react'
import { connect, useDispatch } from 'react-redux'
import fs from 'fs-extra'
import path from 'path'
import { useTranslation } from 'react-i18next'
const remote = require('@electron/remote')
// dialogs in the app look
const appDialog = require('../../../../window/dialog')
import * as THREE from 'three'
import { filter } from 'ramda'
import { Machine, assign } from 'xstate'
import { useMachine } from '@xstate/react'

import {
  getSceneObjects,
  getSelections,

  updateObject,
  createEmotionPreset,
  deleteEmotionPreset,

  undoGroupStart,
  undoGroupEnd
} from '../../../../shared/reducers/shot-generator'
import presetsStorage from '../../../../shared/store/presetsStorage'
import {
  NUM_COLS,
  ITEM_HEIGHT,
  CHARACTER_MODEL
} from '../../../utils/InspectorElementsSettings'
const { id: CHARACTER_MODEL_BASENAME } = CHARACTER_MODEL
import EmotionPresetThumbnailRenderer from './thumbnail-renderer'

import Grid from '../../Grid'
import GridItem from '../GridItem'
import Scrollable from '../../Scrollable'

import { useAsset } from '../../../hooks/use-assets-manager'
import {
  comparePresetNames,
  comparePresetPriority
} from '../../../utils/searchPresetsForTerms'
import SearchList from '../../SearchList'
import { FormPopup } from '../../InspectorKit'
import HelpButton from '../../HelpButton'

import FilepathsContext from '../../../contexts/filepaths'

import systemEmotions from '../../../../shared/reducers/shot-generator-presets/emotions.json'
import { tipProps } from '../../Tip'

const HELP_URI = 'https://github.com/wonderunit/storyboarder/wiki/Creating-Emotions-for-Characters-in-Shot-Generator'

// The template ships with the program (in the package possibly inside app.asar) -> copy it to the user folder and show it there
const emotionTemplateDir = getUserPresetPath => path.join(path.dirname(getUserPresetPath('emotions')), 'emotion-template')
const openEmotionTemplate = (getAssetPath, getUserPresetPath) => {
  // getAssetPath shortens to the file name, so append the folder ourselves
  // two versions: guides only (to draw over) and labeled (for reference)
  const srcDir = path.join(getAssetPath('emotion'), 'vorlage')
  const dir = emotionTemplateDir(getUserPresetPath)
  const files = ['emotion-template-lines.png', 'emotion-template.png']
  try {
    fs.mkdirpSync(dir)
    for (const f of files) {
      // don't overwrite a template the user already painted on
      if (!fs.existsSync(path.join(dir, f))) fs.writeFileSync(path.join(dir, f), fs.readFileSync(path.join(srcDir, f)))
    }
    remote.shell.showItemInFolder(path.join(dir, files[0]))
  } catch (err) {
    console.error(err)
    appDialog.error('Could not open the emotion template.', err)
  }
}

const shortId = (id) => id.toString().substr(0, 7).toLowerCase()

// file dialog starts in the template folder (where own emotions are usually painted), PNG only
const promptForFilepath = async (context) => {
  const dir = context.getUserPresetPath ? emotionTemplateDir(context.getUserPresetPath) : undefined
  return remote.dialog.showOpenDialog(null, {
    title: 'Add own emotion',
    defaultPath: dir && fs.existsSync(dir) ? dir : undefined,
    filters: [{ name: 'PNG image', extensions: ['png'] }],
    properties: ['openFile']
  })
}

// TODO extract to store middleware or store subscriber
const writeEmotionPresets = () => {
  return (dispatch, getState) => {
    let allEmotions = getState().presets.emotions

    let userEmotions = filter(
      ({ id }) => systemEmotions[id] == null,
      allEmotions
    )

    presetsStorage.saveEmotionsPresets({ emotions: userEmotions })
  }
}

const emotionPresetFactory = ({ name, priority = 0 }) => ({
  id: THREE.Math.generateUUID(),
  name,
  priority
})

const createPreset = async (context, event) => {
  let { name, source, sceneObjectId, dispatch, getUserPresetPath, getThumbnailRenderer } = context

  // ensure the emotions user preset directory exists
  fs.mkdirpSync(getUserPresetPath('emotions'))

  let emotionPreset = emotionPresetFactory({ name })

  // import image to presets folder
  let src = source
  let dest = getUserPresetPath('emotions', `${emotionPreset.id}-texture.png`)
  fs.copyFileSync(src, dest)

  // load image as a Texture
  // TODO can this use loadAsset instead?
  let faceTexture = await new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(
      dest,
      resolve,
      null,
      reject
    )
  })

  // generate and write the thumbnail
  let thumbnailFilePath = getUserPresetPath('emotions', `${emotionPreset.id}-thumbnail.jpg`)
  getThumbnailRenderer().render({ faceTexture })
  fs.writeFileSync(
    thumbnailFilePath,
    getThumbnailRenderer().toBase64('image/jpg'),
    'base64'
  )
  getThumbnailRenderer().clear()

  // create preset data
  dispatch(createEmotionPreset(emotionPreset))

  // write presets to file
  dispatch(writeEmotionPresets())

  // set emotion preset for current Character
  selectItem(
    { dispatch },
    {
      sceneObjectId,
      emotionPresetId: emotionPreset.id
    }
  )
}

const deletePreset = (context, event) => {
  let { dispatch, getUserPresetPath } = context
  let { id } = event

  // delete the preset
  dispatch(deleteEmotionPreset(id))

  // write presets to file
  dispatch(writeEmotionPresets())

  // delete the images
  let textureFilepath = getUserPresetPath('emotions', `${id}-texture.png`)
  let thumbnailFilepath = getUserPresetPath('emotions', `${id}-thumbnail.jpg`)

  fs.removeSync(textureFilepath)
  fs.removeSync(thumbnailFilepath)
}

const selectItem = (context, event) => {
  let { dispatch } = context
  let { sceneObjectId, emotionPresetId } = event

  dispatch(undoGroupStart())
  if (emotionPresetId) {
    dispatch(updateObject(sceneObjectId, { emotionPresetId }))
  } else {
    dispatch(updateObject(sceneObjectId, { emotionPresetId: undefined }))
  }
  dispatch(undoGroupEnd())
}

const machine = Machine({
  id: 'emotions',
  initial: 'idle',
  context: {
    placeholder: null,
    name: null,
    source: null,
    sceneObjectId: null
  },
  states: {
    idle: {
      on: {
        SELECT_FILE: 'selectFile',
        SELECT_ITEM: {
          actions: selectItem
        },
        DELETE_PRESET: {
          actions: deletePreset
        }
      }
    },
    selectFile: {
      entry: [
        assign({
          source: () => null,
          sceneObjectId: (context, event) => event.sceneObjectId
        }),
      ],
      invoke: {
        src: promptForFilepath,
        onDone: [
          {
            cond: (context, event) => event.data.canceled,
            target: 'idle'
          },
          {
            actions: assign({
              source: (context, event) => event.data.filePaths[0],
            }),
            target: 'prompt'
          }
        ]
      }
    },
    prompt: {
      entry: assign((context, event) => {
        let basename = path.basename(context.source, path.extname(context.source))
        let placeholder = `${basename}-${shortId(THREE.Math.generateUUID())}`
        return {
          placeholder,
          name: placeholder
        }
      }),
      exit: assign({
        placeholder: () => null
      }),
      on: {
        NAME: {
          actions: assign({ name: (context, event) => event.value })
        },
        CANCEL: 'idle',
        NEXT: 'save'
      }
    },
    save: {
      invoke: {
        src: createPreset,
        onDone: {
          target: 'idle'
        }
      }
    }
  }
})

const mapStateToProps = state => {
  let sceneObjects = getSceneObjects(state)

  let id = getSelections(state)[0]
  let sceneObject = sceneObjects[id]

  return {
    sceneObject,
    userEmotions: filter(
      ({ id }) => systemEmotions[id] == null,
      state.presets.emotions
    ),
    selectedPreset: state.presets.emotions[sceneObject.emotionPresetId]
  }
}
const EmotionInspector = connect(mapStateToProps)(
  React.memo(
    ({
      sceneObject,
      userEmotions,
      selectedPreset,
      big // in the Emotions pop-up: large face tiles instead of the small list grid
    }) => {
      const { t } = useTranslation()
      const { getAssetPath, getUserPresetPath } = useContext(FilepathsContext)

      const { asset: characterGltf } = useAsset(getAssetPath('character', `${CHARACTER_MODEL_BASENAME}.glb`))
      const thumbnailRenderer = useRef()
      const getThumbnailRenderer = () => {
        if (thumbnailRenderer.current == null) {
          thumbnailRenderer.current = characterGltf
            ? new EmotionPresetThumbnailRenderer({ characterGltf })
            : null
        }
        return thumbnailRenderer.current
      }
      // Test access: create a preview image (JPG, base64) for an emotion image, as when adding one
      if (process.env.NODE_ENV === 'development') window.__emotionThumbnail = async (pngPath) => {
        const faceTexture = await new Promise((res, rej) => new THREE.TextureLoader().load(pngPath, res, null, rej))
        getThumbnailRenderer().render({ faceTexture })
        const b64 = getThumbnailRenderer().toBase64('image/jpg')
        getThumbnailRenderer().clear()
        return b64
      }
      // fork: preview for "None" = the character without a face (rendered once, cached next to the own emotions)
      const noneThumbnail = getUserPresetPath('emotions', 'none-thumbnail.jpg')
      const [noneReady, setNoneReady] = useState(() => fs.existsSync(noneThumbnail))
      useEffect(() => {
        if (noneReady || !characterGltf) return
        try {
          const blank = document.createElement('canvas')
          blank.width = blank.height = 8
          getThumbnailRenderer().render({ faceTexture: { image: blank } })
          fs.mkdirpSync(path.dirname(noneThumbnail))
          fs.writeFileSync(noneThumbnail, getThumbnailRenderer().toBase64('image/jpg'), 'base64')
          getThumbnailRenderer().clear()
          setNoneReady(true)
        } catch (err) {
          console.error(err)
        }
      }, [characterGltf, noneReady])

      // fork: "+ Add custom" explains the template and leads to the file dialog
      const [addOpen, setAddOpen] = useState(false)
      const startAdd = () => send({ type: 'SELECT_FILE', sceneObjectId: sceneObject.id })

      useEffect(() => {
        return function cleanup () {
          if (thumbnailRenderer.current) {
            thumbnailRenderer.current.dispose()
            thumbnailRenderer.current = null
          }
        }
      }, [])

      const dispatch = useDispatch()
      const [current, send, service] = useMachine(machine,{
        context: {
          dispatch,
          getAssetPath,
          getUserPresetPath,
          getThumbnailRenderer
        }
      })

      const onModalClose = () => {
        if (current.matches('prompt')) {
          send('CANCEL')
        }
      }

      const onDeletePreset = async ({ id }) => {
        const ok = await appDialog.confirm({
          title: 'Delete preset?',
          message: 'The preset is removed from the list. This cannot be undone.',
          confirmLabel: 'Delete'
        })

        if (!ok) return

        send({ type: 'DELETE_PRESET', id })
      }

      const EMOTION_PRESET_NONE = {
        id: null,
        name: t('shot-generator.inspector.emotions.no-value'),
        keywords: undefined,
        priority: 0
      }

      const presets = [
        EMOTION_PRESET_NONE
      ].concat(
        [
          ...Object.values(systemEmotions),
          ...Object.values(userEmotions)
        ]
        .sort(comparePresetNames)
        .sort(comparePresetPriority)
      )

      const presetsAsGridItems = presets.map(({ id, name, keywords }) => ({
        title: name,
        src: id == null
          ? (noneReady ? noneThumbnail : null)
          : systemEmotions[id] != null
            ? getAssetPath('emotion', `${id}-thumbnail.jpg`)
            : getUserPresetPath('emotions', `${id}-thumbnail.jpg`),
        isSelected: id == null
          ? selectedPreset == null
          : selectedPreset && selectedPreset.id == id,
        id: id,
        onDelete: id == null || systemEmotions[id] != null ? null : onDeletePreset
      }))

      const searchList = useMemo(() =>
        presets.map(({ id, name, keywords }) => ({ id, value: name + ' ' + keywords })),
        [userEmotions]
      )

      const [resultIds, setResultIds] = useState([])
      const onSearch = results => setResultIds(results.map(r => r.id))
      const elements = presetsAsGridItems.filter(({ id }) => resultIds.includes(id))

      return <React.Fragment>
        {current.matches('prompt') && <FormPopup
          title="Name the emotion"
          submitLabel={t("shot-generator.inspector.common.add-preset")}
          onClose={onModalClose}
          onSubmit={() => send('NEXT')}>
          <label className="sg-form__label">{t("shot-generator.inspector.common.select-preset-name")}</label>
          <input
            className="sg-form__input"
            type="text"
            autoFocus
            defaultValue={current.context.placeholder}
            onFocus={e => e.currentTarget.select()}
            onKeyDown={e => e.stopPropagation()}
            onChange={event => send({ type: 'NAME', value: event.currentTarget.value || current.context.placeholder })}
          />
        </FormPopup>}

        {addOpen && <FormPopup
          title="Add own emotion"
          submitLabel="Choose PNG…"
          onClose={() => setAddOpen(false)}
          onSubmit={() => { setAddOpen(false); startAdd() }}>
          <ol className="sg-form__steps">
            <li><b>Open template folder</b> – it holds <b>emotion-template-lines.png</b> (guide lines to paint over) and <b>emotion-template.png</b> (labeled, for reference).</li>
            <li>Paint eyes, brows and mouth on a new layer above the guide lines in any paint program (512 × 512 px, transparent background).</li>
            <li>Hide the guide layer and save as <b>PNG with transparency</b>, best into the same folder.</li>
            <li><b>Choose PNG…</b> picks the file and gives it a name.</li>
          </ol>
          <div className="sg-form__path">{emotionTemplateDir(getUserPresetPath)}</div>
          <div className="sg-form__buttons sg-form__buttons--split sg-form__buttons--inline">
            <button type="button" className="sg-form__btn" onClick={() => openEmotionTemplate(getAssetPath, getUserPresetPath)}>Open template folder</button>
            <button type="button" className="sg-form__btn" onClick={() => remote.shell.openExternal(HELP_URI)}>Help</button>
          </div>
        </FormPopup>}

        <div className="thumbnail-search column">
          <div className="row" style={{ padding: '6px 0' }}>
            <SearchList
              label={t('shot-generator.inspector.emotions.search-list-label')}
              list={searchList}
              onSearch={onSearch}
            />

            <div className="column" style={{ marginLeft: 5 }}> 
              <a className="button_add" href="#"
                style={{ width: 30, height: 34 }}
                {...tipProps('Add custom emotion', 'Paint your own face as a PNG and add it here.')}
                onPointerDown={e => { e.preventDefault(); setAddOpen(true) }}
              >+</a>
            </div>

            <div
              className="column"
              style={{
                width: 20,
                margin: '0 0 0 6px',
                alignSelf: 'center',
                alignItems: 'flex-end'
              }}
            >
              <HelpButton
                url={HELP_URI}
                title={t("shot-generator.inspector.emotions.emotion-creation-help")}/>
            </div>
          </div>
          {big ? <div className="emo-pop__grid">
            <div className="emo-pop__tile emo-pop__tile--add" {...tipProps('Add custom emotion', 'Paint your own face as a PNG and add it here.', null, null, 'left')} onClick={() => setAddOpen(true)}>
              <div className="emo-pop__img"><span className="emo-pop__plus">+</span></div>
              <div className="emo-pop__name">Add custom</div>
            </div>
            {elements.map(el => (
              <div key={el.id || 'none'} className={'emo-pop__tile' + (el.isSelected ? ' emo-pop__tile--active' : '')}
                title={el.title}
                onClick={() => send({ type: 'SELECT_ITEM', sceneObjectId: sceneObject.id, emotionPresetId: el.id })}>
                <div className="emo-pop__img">
                  {el.src && fs.existsSync(el.src) ? <img src={'file:///' + el.src.replace(/\\/g, '/')}/> : <span>–</span>}
                  {el.onDelete && <a href="#" className="emo-pop__del" {...tipProps('Delete', 'Removes this own emotion.')}
                    onClick={e => { e.preventDefault(); e.stopPropagation(); el.onDelete(el) }}>✕</a>}
                </div>
                <div className="emo-pop__name">{el.title}</div>
              </div>
            ))}
          </div> : <div className="thumbnail-search__list">
            <Scrollable>
              <Grid
                itemData={{
                  onSelect: ({ id }) => send({
                    type: 'SELECT_ITEM',
                    sceneObjectId: sceneObject.id,
                    emotionPresetId: id
                  })
                }}
                Component={GridItem}
                elements={elements}
                numCols={NUM_COLS}
                itemHeight={ITEM_HEIGHT}
              />
            </Scrollable>
          </div>}
        </div>

      </React.Fragment>
    }
  )
)
export default EmotionInspector
