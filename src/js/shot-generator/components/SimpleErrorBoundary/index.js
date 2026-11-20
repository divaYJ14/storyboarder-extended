import React from 'react'
import { logCaughtError } from '../../../shared/catch-renderer-errors'
class SimpleErrorBoundary extends React.Component {
    constructor (props) {
      super(props)
      this.state = {
        hasError: false,
        error: null
      }
    }
  
    static getDerivedStateFromError (error) {
      return {
        hasError: true,
        error
      }
    }
  
    componentDidCatch (error, info) {
      console.error(error)
      console.error(info)
      // into log.log too (before: only DevTools); the part just hides itself, so no dialog
      logCaughtError('Shot Generator (component hidden after error)', error, info, { dialog: false })
    }
  
    render() {
      if (this.state.hasError) {
        return (
          <></>
        )
      }
  
      return this.props.children
    }
  }
  
export default SimpleErrorBoundary
  