import express from 'express'

const app = express()
const port = process.env.PORT || 5000 

app.get('/', (req, res) => {
  res.send('Hello World!')
})

app.get('/services', (req, res) => {
  res.send('Tarek Rahman!')
})

app.patch('/services', (req, res) => {
  res.send('Hello World!')
})

app.listen(port, () => {
  console.log(`Example app listening on port ${port}`)
})