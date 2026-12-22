package response

import "github.com/gin-gonic/gin"

type Envelope struct {
	Code  int         `json:"code"`
	Msg   string      `json:"msg"`
	Data  interface{} `json:"data"`
	Total *int64      `json:"total,omitempty"`
}

func OK(c *gin.Context, data interface{}) {
	c.JSON(200, Envelope{Code: 200, Msg: "success", Data: data})
}

func OKMsg(c *gin.Context, msg string, data interface{}) {
	c.JSON(200, Envelope{Code: 200, Msg: msg, Data: data})
}

func OKPage(c *gin.Context, data interface{}, total int64) {
	c.JSON(200, Envelope{Code: 200, Msg: "success", Data: data, Total: &total})
}

func Fail(c *gin.Context, code int, msg string) {
	c.JSON(code, Envelope{Code: code, Msg: msg, Data: nil})
}
