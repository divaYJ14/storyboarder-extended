import React, { useMemo } from 'react'
import { connect } from 'react-redux'

import { InspHead } from '../InspectorKit'
import {
  getSelections
} from '../../../shared/reducers/shot-generator'

const MultiSelectionInspector = connect(
  state => ({
    selectionsCount: getSelections(state).length
  })
)(({ selectionsCount }) => {
  return (
    <div className="insp">
      <InspHead name="Selection" type={`${selectionsCount} items`}/>
    </div>
  )
})

export default MultiSelectionInspector
