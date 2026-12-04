using System.Security.Claims;
using System.Text.Json;
using Microsoft.AspNetCore.Authorization;

namespace KAEAAlumni.API.Authorization;

// 승인 대기(PENDING) 회원도 로그인 토큰을 받지만, 회원 전용 기능은 쓸 수 없어야 한다.
// 이 마크가 붙은 엔드포인트만 승인 대기 상태에서도 그대로 통과시킨다 (내 정보 조회 등).
[AttributeUsage(AttributeTargets.Class | AttributeTargets.Method)]
public sealed class AllowPendingAttribute : Attribute { }

// UseAuthentication() 다음, UseAuthorization() 전에 둔다.
//  - 승인 대기 회원이 [Authorize] 엔드포인트를 부르면 403 + code "PENDING_APPROVAL"로 막는다.
//    (401을 쓰지 않는 이유: 프론트 axios 인터셉터가 401이면 토큰 갱신/로그아웃을 시도하기 때문)
//  - 익명 허용 엔드포인트(게시판 목록 등)는 비회원과 똑같이 보이도록 사용자를 익명으로 바꿔서 통과시킨다.
//    컨트롤러들이 User.Identity.IsAuthenticated로 회원/비회원을 구분하고 있어서, 이렇게 하지 않으면
//    승인 대기 회원이 회원 전용 글/사진을 보게 된다.
// MemberStatus 클레임이 없는 예전 토큰은 승인된 회원으로 취급한다.
public class PendingMemberMiddleware
{
    private readonly RequestDelegate _next;

    public PendingMemberMiddleware(RequestDelegate next) => _next = next;

    public async Task InvokeAsync(HttpContext context)
    {
        var user = context.User;
        var status = user.FindFirstValue("MemberStatus");

        if (user.Identity?.IsAuthenticated == true && status == "PENDING")
        {
            var endpoint = context.GetEndpoint();
            var allowPending = endpoint?.Metadata.GetMetadata<AllowPendingAttribute>() != null;

            if (!allowPending)
            {
                var requiresAuth = endpoint?.Metadata.GetMetadata<IAuthorizeData>() != null
                    && endpoint.Metadata.GetMetadata<IAllowAnonymous>() == null;

                if (requiresAuth)
                {
                    context.Response.StatusCode = StatusCodes.Status403Forbidden;
                    context.Response.ContentType = "application/json";
                    await context.Response.WriteAsync(JsonSerializer.Serialize(new
                    {
                        code = "PENDING_APPROVAL",
                        message = "교우 명부 등록 승인 대기 중입니다. 관리자 승인 후 이용하실 수 있습니다."
                    }));
                    return;
                }

                // 익명 허용 엔드포인트는 비회원으로 취급
                context.User = new ClaimsPrincipal(new ClaimsIdentity());
            }
        }

        await _next(context);
    }
}
